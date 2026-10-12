import { useEffect } from 'react';
import { useRouter } from 'next/router';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import { AppShell } from '../components/AppShell';
import { LandingScreen } from '../screens/LandingScreen';
import { useAuth } from '../contexts/AuthContext';

// The landing page is for guests: a signed-in user goes straight to their notes.
function LandingGate({ t, mode }) {
  const router = useRouter();
  const { ready, isAuthenticated } = useAuth();
  useEffect(() => {
    if (ready && isAuthenticated) router.replace('/notes');
  }, [ready, isAuthenticated, router]);

  if (ready && isAuthenticated) {
    return <Box sx={{ minHeight: '60vh', display: 'grid', placeItems: 'center' }}><CircularProgress /></Box>;
  }
  return <LandingScreen t={t} mode={mode} />;
}

export default function IndexPage() {
  return (
    <AppShell variant="public" landing>
      {({ t, mode }) => <LandingGate t={t} mode={mode} />}
    </AppShell>
  );
}

// Force SSR (skip Automatic Static Optimization) — this app is entirely
// auth/client-state driven, and static prerendering of useRouter()-using
// components fails at build time without a mounted router.
export async function getServerSideProps() {
  return { props: {} };
}
