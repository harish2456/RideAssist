import { Platform } from 'react-native';

export const PRESET_MINIMUM_FARES = [100, 150, 200, 250, 300, 350, 400, 500] as const;

export const VEHICLE_TYPE_OPTIONS = [
  { value: 'auto', label: 'Auto Rickshaw' },
  { value: 'bike', label: 'Bike / Scooter' },
  { value: 'cab_mini', label: 'Mini Cab' },
  { value: 'cab_sedan', label: 'Sedan Cab' },
  { value: 'cab_suv', label: 'SUV / XL' },
  { value: 'ev', label: 'Electric Vehicle (EV)' },
  { value: 'other', label: 'Other Commercial' },
] as const;

export const SUPPORTED_PLATFORM_CATALOG = [
  {
    slug: 'uber',
    name: 'Uber Driver',
    androidPackageName: 'com.ubercab.driver',
    brandColor: '#111827',
  },
  {
    slug: 'rapido',
    name: 'Rapido Captain',
    androidPackageName: 'com.rapido.rider',
    brandColor: '#F59E0B',
  },
  {
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    androidPackageName: 'in.juspay.nammayatripartner',
    brandColor: '#10B981',
  },
  {
    slug: 'ola',
    name: 'Ola Driver',
    androidPackageName: 'com.olacabs.oladriver',
    brandColor: '#65A30D',
  },
  {
    slug: 'indrive',
    name: 'inDrive Driver',
    androidPackageName: 'sinet.startup.inDriver',
    brandColor: '#16A34A',
  },
] as const;

export const DEFAULT_API_BASE_URL =
  Platform.OS === 'android' ? 'http://10.0.2.2:4000/api/v1' : 'http://localhost:4000/api/v1';

export const UI_PREF_KEYS = {
  ONBOARDING_DONE: '@rideassist/ui/onboarding_done',
  THEME_MODE: '@rideassist/ui/theme_mode',
  API_BASE_URL: '@rideassist/ui/api_base_url',
} as const;

export const SECURE_VAULT_KEYS = {
  ACCESS_TOKEN: 'auth_access_token',
  REFRESH_TOKEN: 'auth_refresh_token',
} as const;
