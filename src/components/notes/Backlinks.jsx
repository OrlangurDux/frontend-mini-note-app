// "Linked from": notes whose body contains [[this note's title]].
import { useMemo } from 'react';
import Link from 'next/link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { findBacklinks } from '../../lib/wikilinks';

export function Backlinks({ t, noteId, title, index }) {
  const links = useMemo(() => findBacklinks(index, noteId, title), [index, noteId, title]);
  if (!links.length) return null;
  return (
    <Stack spacing={1} component="section" aria-label={t.nBacklinks}>
      <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: '.08em', lineHeight: 1.5 }}>
        {t.nBacklinks} · {links.length}
      </Typography>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {links.map((n) => (
          <Link key={n.id} href={'/notes/' + encodeURIComponent(n.id)} style={{ textDecoration: 'none' }}>
            <Typography component="span" sx={{
              display: 'inline-block', px: 1.25, py: 0.5, borderRadius: 2, fontSize: 13.5, fontWeight: 500,
              border: 1, borderColor: 'divider', color: 'text.primary',
              '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
            }}>{n.title || t.nUntitled}</Typography>
          </Link>
        ))}
      </Stack>
    </Stack>
  );
}
