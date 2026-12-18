import type { ApplicationVerifier, ConfirmationResult, User } from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { isMobileFirebaseConfigured } from '../config/firebase';
import {
  consumeCachedVerificationMeta,
  fetchRegistrationStatus,
  formatE164Phone,
  readCachedMobileProfile,
  requestPhoneOtp,
  signOutMobileUser,
  submitUserRegistration,
  subscribeToMobileAuth,
  verifyPhoneOtp,
  warmDevOtpWorker,
  writeCachedMobileProfile,
  type RegisteredUserProfile,
  type RegistrationFormInput,
} from '../services/phoneAuth';

export interface MobileAuthContextValue {
  user: User | null;
  profile: RegisteredUserProfile | null;
  authLoading: boolean;
  pendingPhone: string | null;
  error: string | null;
  isConfigured: boolean;
  sendOtp: (
    dialCode: string,
    localPhone: string,
    verifier?: ApplicationVerifier
  ) => Promise<boolean>;
  resendOtp: (verifier?: ApplicationVerifier) => Promise<boolean>;
  confirmOtp: (
    otpCode: string
  ) => Promise<{ verified: boolean; registered: boolean }>;
  completeRegistration: (
    input: RegistrationFormInput
  ) => Promise<RegisteredUserProfile | null>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const MobileAuthContext = createContext<MobileAuthContextValue | null>(null);

interface MobileAuthProviderProps {
  children: ReactNode;
  testValue?: MobileAuthContextValue;
}

export function MobileAuthProvider({ children, testValue }: MobileAuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<RegisteredUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(
    !testValue && isMobileFirebaseConfigured()
  );
  const [pendingPhone, setPendingPhone] = useState<string | null>(null);
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const verifiedCacheRef = useState(
    () => new Map<string, { registered: boolean; profile: RegisteredUserProfile | null }>()
  )[0];

  const configured = isMobileFirebaseConfigured();

  useEffect(() => {
    if (testValue) {
      return;
    }
    if (!configured) {
      setAuthLoading(false);
      return;
    }

    warmDevOtpWorker();
    let active = true;

    const unsubscribe = subscribeToMobileAuth(async (firebaseUser) => {
      if (!active) {
        return;
      }
      if (!firebaseUser) {
        setUser(null);
        setProfile(null);
        setAuthLoading(false);
        return;
      }

      // Unblock UI immediately while hydrating cached profile and refreshing in background.
      setUser(firebaseUser);
      setAuthLoading(false);

      const cached =
        consumeCachedVerificationMeta(firebaseUser.uid) ??
        verifiedCacheRef.get(firebaseUser.uid) ??
        null;
      if (cached) {
        verifiedCacheRef.set(firebaseUser.uid, cached);
        setProfile(cached.registered ? cached.profile : null);
        return;
      }

      const localProfile = await readCachedMobileProfile(firebaseUser.uid);
      if (!active) return;
      if (localProfile) {
        verifiedCacheRef.set(firebaseUser.uid, { registered: true, profile: localProfile });
        setProfile(localProfile);
      }

      try {
        await firebaseUser.getIdToken();
        const status = await fetchRegistrationStatus(firebaseUser.uid);
        if (!active) return;
        verifiedCacheRef.set(firebaseUser.uid, status);
        setProfile(status.registered ? status.profile : null);
        void writeCachedMobileProfile(
          firebaseUser.uid,
          status.registered ? status.profile : null
        );
      } catch (err) {
        if (!active) return;
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code: unknown }).code)
            : '';
        const msg = err instanceof Error ? err.message : '';
        if (
          code === 'auth/invalid-refresh-token' ||
          code === 'auth/user-token-expired' ||
          code === 'auth/user-not-found' ||
          msg.includes('invalid-refresh-token')
        ) {
          await signOutMobileUser().catch(() => undefined);
          setUser(null);
          setProfile(null);
          void writeCachedMobileProfile(firebaseUser.uid, null);
        } else if (!localProfile) {
          setProfile(null);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [configured, testValue]);

  const sendOtp = useCallback(
    async (
      dialCode: string,
      localPhone: string,
      verifier?: ApplicationVerifier
    ): Promise<boolean> => {
      setError(null);
      const e164 = formatE164Phone(dialCode, localPhone);
      try {
        const result = await requestPhoneOtp(e164, verifier);
        setPendingPhone(e164);
        setConfirmationResult(result);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to send OTP.');
        return false;
      }
    },
    []
  );

  const resendOtp = useCallback(
    async (verifier?: ApplicationVerifier): Promise<boolean> => {
      if (!pendingPhone) {
        setError('No phone number pending verification.');
        return false;
      }
      setError(null);
      try {
        const result = await requestPhoneOtp(pendingPhone, verifier);
        setConfirmationResult(result);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to resend OTP.');
        return false;
      }
    },
    [pendingPhone]
  );

  const confirmOtp = useCallback(
    async (otpCode: string): Promise<{ verified: boolean; registered: boolean }> => {
      if (!confirmationResult) {
        setError('Verification session expired. Please request a new OTP.');
        return { verified: false, registered: false };
      }

      setError(null);
      try {
        const verifiedUser = await verifyPhoneOtp(confirmationResult, otpCode);
        const cached =
          consumeCachedVerificationMeta(verifiedUser.uid) ??
          verifiedCacheRef.get(verifiedUser.uid) ??
          null;
        if (cached) {
          verifiedCacheRef.set(verifiedUser.uid, cached);
        }
        setUser(verifiedUser);
        setConfirmationResult(null);

        const status = cached ?? (await fetchRegistrationStatus(verifiedUser.uid));
        verifiedCacheRef.set(verifiedUser.uid, status);
        setProfile(status.registered ? status.profile : null);
        void writeCachedMobileProfile(
          verifiedUser.uid,
          status.registered ? status.profile : null
        );
        return { verified: true, registered: status.registered };
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Invalid verification code.');
        return { verified: false, registered: false };
      }
    },
    [confirmationResult]
  );

  const completeRegistration = useCallback(
    async (input: RegistrationFormInput): Promise<RegisteredUserProfile | null> => {
      setError(null);
      try {
        const createdProfile = await submitUserRegistration(input);
        verifiedCacheRef.set(createdProfile.uid, { registered: true, profile: createdProfile });
        void writeCachedMobileProfile(createdProfile.uid, createdProfile);
        setProfile(createdProfile);
        setPendingPhone(null);
        return createdProfile;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Registration failed.');
        return null;
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setError(null);
    const currentUid = user?.uid;
    verifiedCacheRef.clear();
    if (currentUid) {
      void writeCachedMobileProfile(currentUid, null);
    }
    await signOutMobileUser();
    setUser(null);
    setProfile(null);
    setPendingPhone(null);
    setConfirmationResult(null);
  }, [user?.uid]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const value: MobileAuthContextValue = testValue ?? {
    user,
    profile,
    authLoading,
    pendingPhone,
    error,
    isConfigured: configured,
    sendOtp,
    resendOtp,
    confirmOtp,
    completeRegistration,
    logout,
    clearError,
  };

  return <MobileAuthContext.Provider value={value}>{children}</MobileAuthContext.Provider>;
}

export function useMobileAuth(): MobileAuthContextValue {
  const ctx = useContext(MobileAuthContext);
  if (!ctx) {
    throw new Error('useMobileAuth must be used within a MobileAuthProvider');
  }
  return ctx;
}
