import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { auth, db, storage } from '../config/firebaseAdmin';
import { syncAccountDeletionToMongo } from '../db/mongoRepository';
import { assertAdminRole } from '../utils/authGuards';

const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';

/**
 * Performs trusted server-side account deletion and cleanup across Firestore, Storage, and Firebase Auth,
 * retaining only minimal anonymized compliance audit metadata.
 */
export async function executeServerAccountDeletion(
  targetUid: string,
  initiatedBy: string,
  reason: string
) {
  const userRef = db.collection('users').doc(targetUid);
  const userSnap = await userRef.get();
  const phoneNumber =
    typeof userSnap.data()?.phoneNumber === 'string' ? userSnap.data()!.phoneNumber : null;

  const batch = db.batch();
  batch.delete(userRef);
  batch.delete(db.collection('userPreferences').doc(targetUid));
  batch.delete(db.collection('userLocations').doc(targetUid));
  batch.delete(db.collection('userDevices').doc(targetUid));
  if (phoneNumber) {
    batch.delete(db.collection('phoneRegistrations').doc(encodeURIComponent(phoneNumber)));
  }

  const deletionReqRef = db.collection('deletionRequests').doc(targetUid);
  batch.set(
    deletionReqRef,
    {
      uid: targetUid,
      status: 'completed',
      initiatedBy,
      reason,
      completedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  const auditRef = db.collection('adminLogs').doc();
  batch.set(auditRef, {
    logId: auditRef.id,
    adminId: initiatedBy,
    action: 'account.deleted',
    targetCollection: 'users',
    targetId: targetUid,
    metadata: { reason },
    createdAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();

  await syncAccountDeletionToMongo({
    uid: targetUid,
    initiatedBy,
    reason,
    logId: auditRef.id,
  });

  // Clean up user profile & verification files in Firebase Storage
  try {
    const bucket = storage.bucket();
    await Promise.all([
      bucket.deleteFiles({ prefix: `users/${targetUid}/` }),
      bucket.deleteFiles({ prefix: `verifications/${targetUid}/` }),
    ]);
  } catch (err) {
    console.warn('[AccountDeletion] Storage cleanup warning:', err);
  }

  // Delete Firebase Auth account
  try {
    await auth.deleteUser(targetUid);
  } catch (err) {
    console.warn('[AccountDeletion] Auth deleteUser warning:', err);
  }

  return { deleted: true, uid: targetUid };
}

/**
 * Allows an authenticated user to delete their own account through the server-side workflow.
 */
export async function handleRequestAccountDeletion(
  uid: string | undefined,
  data: unknown
) {
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  const payload =
    data && typeof data === 'object'
      ? (data as { confirmText?: unknown; reason?: unknown })
      : {};
  const confirmText =
    typeof payload.confirmText === 'string' ? payload.confirmText.trim() : '';
  const reason =
    typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 300) : 'user_requested';

  if (confirmText !== 'DELETE') {
    throw new HttpsError('invalid-argument', 'Type DELETE to confirm account deletion.');
  }

  return executeServerAccountDeletion(uid, uid, reason || 'user_requested');
}

export const requestAccountDeletion = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) => handleRequestAccountDeletion(request.auth?.uid, request.data)
);

/**
 * Allows a Super Admin to execute an account deletion request from the Admin Dashboard.
 */
export async function handleAdminDeleteUser(
  callerUid: string | undefined,
  claims: Record<string, unknown> | undefined,
  data: unknown
) {
  const admin = await assertAdminRole(callerUid, claims, ['super_admin']);
  const payload =
    data && typeof data === 'object' ? (data as { targetUid?: unknown; reason?: unknown }) : {};
  const targetUid = typeof payload.targetUid === 'string' ? payload.targetUid.trim() : '';
  const reason =
    typeof payload.reason === 'string' ? payload.reason.trim().slice(0, 300) : 'admin_deleted';

  if (!targetUid) {
    throw new HttpsError('invalid-argument', 'targetUid is required.');
  }

  return executeServerAccountDeletion(targetUid, admin.uid, reason);
}

export const adminDeleteUser = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) =>
    handleAdminDeleteUser(request.auth?.uid, request.auth?.token, request.data)
);
