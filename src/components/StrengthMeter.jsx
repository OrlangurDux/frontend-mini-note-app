import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

const MIN_ENTROPY = 60;

// Longest run of characters stepping up/down by exactly one code point
// ("abcd", "987", "Zyx") — the backend validator rejects sequences like
// "abcdefg" even inside otherwise-long passwords.
function longestSeqRun(pw) {
  let best = 1, run = 1;
  for (let i = 1; i < pw.length; i++) {
    const d = pw.charCodeAt(i) - pw.charCodeAt(i - 1);
    run = (d === 1 || d === -1) ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}

function longestRepeatRun(pw) {
  let best = 1, run = 1;
  for (let i = 1; i < pw.length; i++) {
    run = pw[i] === pw[i - 1] ? run + 1 : 1;
    if (run > best) best = run;
  }
  return best;
}

// Mirrors the backend's entropy check (error code 9) closely enough to
// pre-validate on the client: length * log2(charset size), minus penalties
// for sequential ("abcdefg") and repeated ("xxx") runs. Verified against
// the live API: passes MyStr0ng!Pass, Aa11!!xxyy, axb1cyd2ezf3; rejects
// anything <=9 chars, xQ9mZ2vKwN, Abcdefg1!xxx, abcdefghijklmno1P.
export function passwordEntropy(pw) {
  if (!pw) return 0;
  let charset = 0;
  if (/[a-z]/.test(pw)) charset += 26;
  if (/[A-Z]/.test(pw)) charset += 26;
  if (/\d/.test(pw)) charset += 10;
  if (/[^A-Za-z0-9]/.test(pw)) charset += 33;
  let bits = pw.length * Math.log2(charset || 1);
  const seq = longestSeqRun(pw);
  if (seq >= 3) bits -= seq * 4;
  const rep = longestRepeatRun(pw);
  if (rep >= 3) bits -= (rep - 2) * 10;
  return bits;
}

export function isPasswordPolicyOk(pw) {
  return passwordEntropy(pw) >= MIN_ENTROPY;
}

export function scorePassword(pw) {
  if (!pw) return -1;
  // A password the backend would reject can't score above "weak" — keeps
  // the meter honest with the actual server-side policy.
  if (!isPasswordPolicyOk(pw)) return pw.length >= 10 ? 1 : 0;
  let score = 0;
  if (pw.length >= 10) score++;
  if (pw.length >= 14) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(4, Math.max(2, score));
}

export function StrengthMeter({ value, labels }) {
  const score = scorePassword(value);
  if (score < 0) return null;
  const colors = ['#ef4444', '#f59e0b', '#eab308', '#84cc16', '#22c55e'];
  return (
    <Stack spacing={0.75} sx={{ mt: -1 }}>
      <Stack direction="row" spacing={0.5}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Box key={i} sx={{
            height: 4, flex: 1, borderRadius: 999,
            bgcolor: i <= score ? colors[score] : 'action.hover',
            transition: 'background-color .25s',
          }} />
        ))}
      </Stack>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>{labels[score]}</Typography>
    </Stack>
  );
}
