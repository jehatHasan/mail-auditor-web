import { useEffect, useState } from 'react';
import {
  applyThemeClass,
  loadSettings,
  saveSettings,
} from './data/local/PreferencesManager';
import type { AppSettings } from './domain/model/Models';
import { FirebaseProvider } from './lib/FirebaseContext';
import { parseHashRoute, type Route } from './lib/router';
import { AppShell } from './ui/components/AppShell';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import { BatchPhotoScreen } from './ui/screens/batch_photo/BatchPhotoScreen';
import { CashierScannerScreen } from './ui/screens/cashier_scanner/CashierScannerScreen';
import { DashboardScreen } from './ui/screens/dashboard/DashboardScreen';
import { GlobalSearchScreen } from './ui/screens/global_search/GlobalSearchScreen';
import { HomeScreen } from './ui/screens/home/HomeScreen';
import { LiveScannerScreen } from './ui/screens/live_scanner/LiveScannerScreen';
import { ManifestImportScreen } from './ui/screens/manifest_import/ManifestImportScreen';
import { MixedManifestImportScreen } from './ui/screens/manifest_import/MixedManifestImportScreen';
import { ReportExportScreen } from './ui/screens/report_export/ReportExportScreen';
import { ResentParcelsScreen } from './ui/screens/resent_parcels/ResentParcelsScreen';
import { SettingsScreen } from './ui/screens/settings/SettingsScreen';

export default function App() {
  const [route, setRoute] = useState<Route>(() =>
    parseHashRoute(window.location.hash)
  );
  const [settings, setSettings] = useState<AppSettings>(() => {
    const initial = loadSettings();
    applyThemeClass(initial.darkTheme);
    return initial;
  });

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const updateSettings = (patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const renderScreen = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen />;
      case 'import':
        return (
          <ManifestImportScreen sessionId={route.sessionId} settings={settings} />
        );
      case 'import-mixed':
        return (
          <MixedManifestImportScreen
            sessionId={route.sessionId}
            settings={settings}
          />
        );
      case 'scanner':
        return (
          <LiveScannerScreen
            sessionId={route.sessionId}
            settings={settings}
            onUpdateSettings={updateSettings}
          />
        );
      case 'cashier':
        return (
          <CashierScannerScreen
            sessionId={route.sessionId}
            settings={settings}
            onUpdateSettings={updateSettings}
          />
        );
      case 'batch':
        return (
          <BatchPhotoScreen sessionId={route.sessionId} settings={settings} />
        );
      case 'dashboard':
        return <DashboardScreen sessionId={route.sessionId} />;
      case 'export':
        return <ReportExportScreen sessionId={route.sessionId} />;
      case 'search':
        return <GlobalSearchScreen />;
      case 'resent':
        return <ResentParcelsScreen />;
      case 'settings':
        return (
          <SettingsScreen
            settings={settings}
            onUpdateSettings={updateSettings}
          />
        );
    }
  };

  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AppShell
          route={route}
          settings={settings}
          onToggleTheme={() => updateSettings({ darkTheme: !settings.darkTheme })}
        >
          {renderScreen()}
        </AppShell>
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
