import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PageIndicator } from '../src/components/PageIndicator';
import { PrimaryButton } from '../src/components/PrimaryButton';
import { ONBOARDING_SLIDES } from '../src/constants/onboarding';
import { useMobileAuth } from '../src/context/MobileAuthContext';
import { setOnboardingCompleted } from '../src/services/onboardingStorage';

const AUTO_SLIDE_INTERVAL_MS = 2000;

export default function OnboardingScreen() {
  const router = useRouter();
  const { user, profile } = useMobileAuth();
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isSaving, setIsSaving] = useState(false);

  const fadeAnim = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;

  const totalSlides = ONBOARDING_SLIDES.length;
  const activeSlide = ONBOARDING_SLIDES[currentIndex];
  const isLastSlide = currentIndex === totalSlides - 1;

  const animateTransition = useCallback(
    (direction: 1 | -1) => {
      fadeAnim.setValue(0.35);
      translateX.setValue(direction * 22);
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 280,
          useNativeDriver: true,
        }),
        Animated.spring(translateX, {
          toValue: 0,
          tension: 70,
          friction: 11,
          useNativeDriver: true,
        }),
      ]).start();
    },
    [fadeAnim, translateX]
  );

  // Auto-advance the 4 onboarding images every 2 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      animateTransition(1);
      setCurrentIndex((prev) => (prev + 1) % totalSlides);
    }, AUTO_SLIDE_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [animateTransition, currentIndex, totalSlides]);

  const finishOnboarding = () => {
    if (isSaving) {
      return;
    }
    setIsSaving(true);
    void setOnboardingCompleted(true);
    if (user && profile?.registrationCompleted) {
      router.replace('/home');
    } else if (user) {
      router.replace('/register');
    } else {
      router.replace('/login');
    }
  };

  const handleNext = () => {
    if (isLastSlide) {
      void finishOnboarding();
      return;
    }
    animateTransition(1);
    setCurrentIndex((prev) => Math.min(prev + 1, totalSlides - 1));
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#1D0508' }}>
      {/* Full-Screen Hero Photo Background */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            opacity: fadeAnim,
            transform: [{ translateX }],
          },
        ]}
      >
        <Image
          source={activeSlide.image}
          resizeMode="cover"
          style={{ width: '100%', height: '100%' }}
        />
      </Animated.View>

      {/* Smooth Dark Burgundy Scrim Overlay from bottom */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: '56%',
          backgroundColor: 'rgba(29, 5, 8, 0.55)',
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: '36%',
          backgroundColor: 'rgba(29, 5, 8, 0.85)',
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: '20%',
          backgroundColor: '#1D0508',
        }}
      />

      <SafeAreaView
        edges={['top', 'bottom']}
        style={{ flex: 1, justifyContent: 'space-between', zIndex: 10 }}
        className="px-6 pb-8 pt-3"
      >
        {/* Top Right Skip Pill Button */}
        <View className="flex-row items-center justify-end">
          <Pressable
            testID="onboarding-skip-button"
            accessibilityRole="button"
            accessibilityLabel="Skip"
            disabled={isSaving}
            onPress={finishOnboarding}
            className="rounded-full border border-white/25 bg-black/35 px-4 py-1.5 active:bg-black/55"
          >
            <Text className="text-sm font-semibold text-[#FAF4EC]">Skip</Text>
          </Pressable>
        </View>

        {/* Bottom Copy, 4 Dots & Full-Width Gold Next Button */}
        <View className="gap-5">
          <Animated.View
            style={{
              opacity: fadeAnim,
              transform: [{ translateX }],
            }}
            className="items-center px-2"
          >
            <Text className="text-center text-3xl font-bold tracking-tight text-white">
              {activeSlide.title}
            </Text>
            <Text className="mt-2.5 max-w-xs text-center text-sm leading-5 text-[#EBD9BE]/90">
              {activeSlide.description}
            </Text>
          </Animated.View>

          <PageIndicator total={totalSlides} currentIndex={currentIndex} tone="dark" />

          <PrimaryButton
            testID={isLastSlide ? 'onboarding-get-started-button' : 'onboarding-next-button'}
            label={isLastSlide ? 'Get Started' : 'Next'}
            variant="gold"
            loading={isSaving}
            onPress={handleNext}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}
