import { useRouter } from 'next/router';
import { AppShell } from '../components/AppShell';
import { ForgotEmailScreen } from '../screens/ForgotEmailScreen';
import { ForgotCodeScreen } from '../screens/ForgotCodeScreen';

// Link from the recovery email: /forgot?token=<restore_token> skips the
// email step and opens the code screen with the token filled in.
const TOKEN_RE = /^[\w-]{8,128}$/;

export default function ForgotPage() {
  const { query } = useRouter();
  const token = typeof query.token === 'string' ? query.token.trim() : '';
  const valid = TOKEN_RE.test(token);
  return (
    <AppShell variant="public">
      {({ t }) => (valid ? <ForgotCodeScreen t={t} initialToken={token} /> : <ForgotEmailScreen t={t} />)}
    </AppShell>
  );
}

// Force SSR (skip Automatic Static Optimization) — this app is entirely
// auth/client-state driven, and static prerendering of useRouter()-using
// components fails at build time without a mounted router.
export async function getServerSideProps() {
  return { props: {} };
}
