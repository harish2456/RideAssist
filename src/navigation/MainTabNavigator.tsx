import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { MainTabParamList } from './types';
import { useTheme } from '../context/ThemeContext';
import { AppIcon } from '../components/AppIcon';
import { HomeDashboardScreen } from '../screens/dashboard/HomeDashboardScreen';
import { PlatformManagementScreen } from '../screens/platforms/PlatformManagementScreen';
import { RideActivityScreen } from '../screens/rides/RideActivityScreen';
import { SubscriptionPlansScreen } from '../screens/subscriptions/SubscriptionPlansScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const MainTabNavigator: React.FC = () => {
  const { palette } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.inactive,
        tabBarStyle: {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
          height: 64,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeDashboardScreen}
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <AppIcon name="home" size={size - 2} color={color} />,
        }}
      />
      <Tab.Screen
        name="PlatformsTab"
        component={PlatformManagementScreen}
        options={{
          title: 'Platforms',
          tabBarIcon: ({ color, size }) => <AppIcon name="layers" size={size - 2} color={color} />,
        }}
      />
      <Tab.Screen
        name="ActivityTab"
        component={RideActivityScreen}
        options={{
          title: 'Activity',
          tabBarIcon: ({ color, size }) => <AppIcon name="activity" size={size - 2} color={color} />,
        }}
      />
      <Tab.Screen
        name="PlansTab"
        component={SubscriptionPlansScreen}
        options={{
          title: 'Plans',
          tabBarIcon: ({ color, size }) => <AppIcon name="crown" size={size - 2} color={color} />,
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <AppIcon name="user" size={size - 2} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
};
