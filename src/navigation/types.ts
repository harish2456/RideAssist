import { RazorpayOrderData } from '../types';

export type RootStackParamList = {
  Splash: undefined;
  Welcome: undefined;
  Onboarding: undefined;
  Login: undefined;
  Register: undefined;
  OtpVerification: { phoneNumber: string; purpose: 'login' | 'register'; devOtp?: string };
  DriverProfileSetup: { isEditing?: boolean } | undefined;
  MainTabs: undefined;
  RideAssistant: undefined;
  FareFilter: { activationFlow?: boolean } | undefined;
  FloatingAssistant: undefined;
  PlatformManagement: undefined;
  RideActivity: undefined;
  OpportunityDetail: { opportunityId: string };
  Analytics: undefined;
  SubscriptionPlans: undefined;
  RazorpayCheckout: { order: RazorpayOrderData };
  PaymentSuccess: {
    planName: string;
    amountInr: number;
    paymentId: string;
    expiresAt: string;
  };
  PaymentFailure: {
    planCode: 'monthly_199' | 'yearly_1999';
    orderId: string;
    reason: string;
  };
  PaymentHistory: undefined;
  Settings: undefined;
  HelpSupport: undefined;
  PrivacyPolicy: undefined;
  TermsConditions: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  SubscriptionTab: undefined;
  ProfileTab: undefined;
};
