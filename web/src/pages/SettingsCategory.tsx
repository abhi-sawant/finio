import type { ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import Header from '@/components/ui/header';
import { HeaderIconButton } from '@/components/ui/header-icon-button';
import Main from '@/components/ui/main';
import { CloudAccountSection } from '@/components/settings/CloudAccountSection';
import { BackupSection } from '@/components/settings/BackupSection';
import { SyncSection } from '@/components/settings/SyncSection';
import { ProfileSection } from '@/components/settings/ProfileSection';
import { AppLockSection } from '@/components/settings/AppLockSection';
import { UnhidePinSection } from '@/components/settings/UnhidePinSection';
import { NotificationsSection } from '@/components/settings/NotificationsSection';

const categories: Record<string, { title: string; body: ReactNode }> = {
  account: { title: 'Cloud account', body: <CloudAccountSection /> },
  backup: {
    title: 'Backup & sync',
    body: (
      <>
        <SyncSection />
        <BackupSection />
      </>
    ),
  },
  profile: { title: 'Profile & preferences', body: <ProfileSection /> },
  security: {
    title: 'Security',
    body: (
      <div className="space-y-4">
        <AppLockSection />
        <UnhidePinSection />
      </div>
    ),
  },
  notifications: { title: 'Notifications', body: <NotificationsSection /> },
};

export default function SettingsCategory() {
  const { category = '' } = useParams();
  const navigate = useNavigate();
  const entry = Object.hasOwn(categories, category) ? categories[category] : null;
  if (!entry) return <Navigate to="/settings" replace />;

  return (
    <>
      <Header innerClassName="rail:max-w-2xl justify-start gap-2">
        <HeaderIconButton onClick={() => navigate('/settings')} aria-label="Back to settings">
          <ArrowLeft />
        </HeaderIconButton>
        <h1 className="text-base font-semibold">{entry.title}</h1>
      </Header>
      <Main className="rail:max-w-2xl">{entry.body}</Main>
    </>
  );
}
