import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { NextSeo } from 'next-seo';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Button from '@mui/material/Button';
import Grid from '@mui/material/Grid';
import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import { Icon } from '../components/Icon';
import { NotesToolbar } from '../components/notes/NotesToolbar';
import { NoteCard } from '../components/notes/NoteCard';
import { NotesPagination } from '../components/notes/NotesPagination';
import { useCategories } from '../contexts/CategoriesContext';
import { NoteTags, SUGGESTED_TAGS } from '../lib/notesTags';
import { Prefs } from '../lib/prefs';
import { readNoteFilter, writeNoteFilter, FILTER_EVENT } from '../lib/noteFilter';
import { PAGINATION_DEFAULTS } from '../config';
import * as notesApi from '../lib/api/notes';

export function NotesScreen({ t, mode }) {
  const router = useRouter();
  const { categories, byId: categoryById } = useCategories();

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0); // 0-based in UI, backend is 1-based
  const [perPage, setPerPage] = useState(PAGINATION_DEFAULTS.perPage);
  const [query, setQuery] = useState('');
  // §6.18: status / category / starred are independent ANDed dimensions,
  // persisted as one device setting and restored before the first list
  // paint. Writers elsewhere (Categories tab) update the same pref and
  // ping FILTER_EVENT; the listener below re-reads it.
  const [status, setStatus] = useState('all');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('updated');
  // Grid/list is a local-only preference for now (see Prefs — same
  // localStorage mechanism as theme/language, gated on cookie consent).
  // Start from the SSR default ('grid') and only switch to the stored
  // choice after mount, so server and first client render stay in sync.
  const [view, setViewState] = useState('grid');
  useEffect(() => { setViewState(Prefs.get('view', 'grid')); }, []);
  const setView = (v) => { setViewState(v); Prefs.set('view', v); };

  useEffect(() => {
    const apply = () => {
      const f = readNoteFilter();
      setStatus(f.status);
      setCategoryFilter(f.categoryId);
      setFavoriteOnly(f.starred);
    };
    apply();
    window.addEventListener(FILTER_EVENT, apply);
    return () => window.removeEventListener(FILTER_EVENT, apply);
  }, []);
  // Persist the whole combination on every change (search is not saved).
  // Skipped on mount: the first run still sees the SSR defaults and would
  // clobber the persisted filter before the restore above re-renders.
  const filterMounted = useRef(false);
  useEffect(() => {
    if (!filterMounted.current) { filterMounted.current = true; return; }
    writeNoteFilter({ status, categoryId: categoryFilter, starred: favoriteOnly });
  }, [status, categoryFilter, favoriteOnly]);

  // §6.18 integrity: if the filtered category was deleted, drop just that
  // dimension — status/starred stay as they were.
  useEffect(() => {
    if (categoryFilter && categories.length && !categories.some((c) => c.id === categoryFilter)) {
      setCategoryFilter('');
    }
  }, [categoryFilter, categories]);

  // Repeat-tap on the active status chip clears just that dimension.
  const onStatus = (v) => setStatus((cur) => (cur === v ? 'all' : v));
  const resetFilter = () => { setStatus('all'); setCategoryFilter(''); setFavoriteOnly(false); setTag(''); };
  // Re-picking the active category in its menu clears it too.
  const onCategoryId = (v) => setCategoryFilter((cur) => (cur === v ? '' : v));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [toast, setToast] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      if (query.trim()) {
        const res = await notesApi.searchNotes(query.trim());
        const data = res?.data;
        const list = Array.isArray(data) ? data : data?.items || [];
        setItems(list);
        setTotal(list.length);
      } else {
        const res = await notesApi.listNotes({ page: page + 1, perPage, favorite: favoriteOnly });
        setItems(res?.data?.items || []);
        setTotal(res?.data?.total || 0);
      }
    } catch (err) {
      setLoadError(err.message || t.nLoadError);
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, perPage, query, favoriteOnly, t.nLoadError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(0); }, [query, favoriteOnly]);

  // Status/category/tag filters and sorting only apply to the page/results
  // already fetched — the backend has no filter/sort query params yet.
  // `favorite` is already applied server-side above (except in search mode,
  // where the search endpoint has no such param) — filtering again here is
  // a no-op once the list endpoint already did it, and covers search mode.
  // Filtering by a category covers its nested subcategories too (§6.18).
  const categoryIds = useMemo(() => {
    if (!categoryFilter) return null;
    const ids = new Set([categoryFilter]);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of categories) {
        if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) { ids.add(c.id); grew = true; }
      }
    }
    return ids;
  }, [categoryFilter, categories]);

  const filtered = useMemo(() => {
    let xs = items.slice();
    if (status !== 'all') xs = xs.filter((n) => n.status === status);
    if (favoriteOnly) xs = xs.filter((n) => !!n.favorite);
    if (categoryIds) xs = xs.filter((n) => categoryIds.has(n.category_id));
    if (tag) xs = xs.filter((n) => NoteTags.get(n.id).includes(tag));
    const cmp = {
      updated: (a, b) => new Date(b.updated_at) - new Date(a.updated_at),
      newest: (a, b) => new Date(b.created_at) - new Date(a.created_at),
      oldest: (a, b) => new Date(a.created_at) - new Date(b.created_at),
      az: (a, b) => (a.title || '').localeCompare(b.title || ''),
    };
    xs.sort(cmp[sort] || cmp.updated);
    return xs;
  }, [items, status, favoriteOnly, categoryFilter, tag, sort]);

  const allTags = useMemo(() => NoteTags.allTags(), [items]);
  const pageCount = Math.max(1, Math.ceil(total / perPage));

  const open = (n) => router.push('/notes/' + n.id);
  const edit = (n) => router.push('/notes/' + n.id + '?edit=1');

  // Category can be picked/changed right in the note editor, so creation
  // itself doesn't need to ask up front — pre-fill from the active filter
  // if there is one, since that's the most likely intent.
  const onNew = async () => {
    try {
      const res = await notesApi.createNote({ title: t.nUntitled, note: '', categoryId: categoryFilter || '', status: 'draft' });
      const id = res?.data?.id;
      if (id) router.push('/notes/' + id + '?edit=1');
      else load();
    } catch (err) {
      setLoadError(err.message || t.nLoadError);
    }
  };

  const duplicate = async (n) => {
    try {
      await notesApi.createNote({ title: n.title + ' (copy)', note: n.note, categoryId: n.category_id || '', status: n.status });
      setToast(t.nDuplicatedToast);
      load();
    } catch (err) {
      setLoadError(err.message || t.nLoadError);
    }
  };

  const toggleFavorite = async (n) => {
    const wasFavorite = !!n.favorite;
    setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, favorite: !wasFavorite } : x)));
    try {
      await notesApi.toggleFavorite(n.id);
    } catch (err) {
      setItems((xs) => xs.map((x) => (x.id === n.id ? { ...x, favorite: wasFavorite } : x)));
      setLoadError(err.message || t.nFavoriteError);
    }
  };

  const askDelete = (n) => setConfirm(n);
  const doDelete = async () => {
    if (!confirm) return;
    try {
      await notesApi.deleteNote(confirm.id);
      NoteTags.remove(confirm.id);
      setConfirm(null);
      setToast(t.nDeletedToast);
      load();
    } catch (err) {
      setConfirm(null);
      setLoadError(err.message || t.nLoadError);
    }
  };

  return (
    <Box sx={{
      flex: 1, position: 'relative', bgcolor: 'background.default',
      backgroundImage: mode === 'dark'
        ? 'radial-gradient(1000px 600px at 90% 0%, rgba(25,118,210,.10), transparent 60%)'
        : 'radial-gradient(1000px 600px at 90% 0%, rgba(144,202,249,.18), transparent 60%)',
    }}>
      <NextSeo title={t.nSeoTitle} noindex nofollow />
      <Container maxWidth="lg" sx={{ py: { xs: 3, sm: 5 } }}>
        <Stack spacing={3}>
          <NotesToolbar t={t}
            query={query} onQuery={setQuery}
            status={status} onStatus={onStatus} onResetAll={resetFilter}
            favoriteOnly={favoriteOnly} onFavoriteOnly={setFavoriteOnly}
            categoryId={categoryFilter} onCategoryId={onCategoryId} categories={categories}
            tag={tag} onTag={setTag} allTags={allTags}
            sort={sort} onSort={setSort}
            view={view} onView={setView}
            onNew={onNew} />

          {loadError && <Alert severity="error" variant="outlined" sx={{ borderRadius: 2 }}>{loadError}</Alert>}

          {!loading && filtered.length === 0 ? (
            <Stack alignItems="center" spacing={1.5} sx={{ py: 8, color: 'text.secondary' }}>
              <Icon d="M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM21 21l-4.3-4.3" size={36} sw={1.4} />
              <Typography sx={{ fontWeight: 600 }}>{t.nEmptyTitle}</Typography>
              <Typography variant="body2">{t.nEmptyBody}</Typography>
              <Button variant="outlined" sx={{ textTransform: 'none', borderRadius: 2, mt: 1 }}
                      onClick={() => { setQuery(''); resetFilter(); }}>{t.nClear}</Button>
            </Stack>
          ) : view === 'grid' ? (
            <Grid container spacing={2.25}>
              {filtered.map((n) => (
                <Grid item xs={12} sm={6} md={4} key={n.id}>
                  <NoteCard t={t} note={n} view="grid"
                    categoryName={categoryById[n.category_id]?.name} tags={NoteTags.get(n.id)}
                    onOpen={open} onEdit={edit} onDuplicate={duplicate} onDelete={askDelete} onToggleFavorite={toggleFavorite} />
                </Grid>
              ))}
            </Grid>
          ) : (
            <Stack spacing={1.25}>
              {filtered.map((n) => (
                <NoteCard key={n.id} t={t} note={n} view="list"
                  categoryName={categoryById[n.category_id]?.name} tags={NoteTags.get(n.id)}
                  onOpen={open} onEdit={edit} onDuplicate={duplicate} onDelete={askDelete} onToggleFavorite={toggleFavorite} />
              ))}
            </Stack>
          )}

          {!query.trim() && total > 0 && (
            <NotesPagination t={t} page={page} pageCount={pageCount} total={total}
              perPage={perPage} onPage={setPage} onPerPage={(v) => { setPerPage(v); setPage(0); }} />
          )}
        </Stack>
      </Container>

      <Dialog open={!!confirm} onClose={() => setConfirm(null)} PaperProps={{ sx: { borderRadius: 3, p: 1 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>{t.nDeleteConfirmT}</DialogTitle>
        <DialogContent><DialogContentText>{t.nDeleteConfirmB}</DialogContentText></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirm(null)} sx={{ textTransform: 'none' }}>{t.nCancel}</Button>
          <Button onClick={doDelete} variant="contained" color="error" disableElevation sx={{ textTransform: 'none', borderRadius: 2 }}>{t.nDelete}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={2000} onClose={() => setToast('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="success" variant="filled" sx={{ borderRadius: 2 }}>{toast}</Alert>
      </Snackbar>
    </Box>
  );
}
