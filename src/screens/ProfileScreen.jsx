import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { NextSeo } from 'next-seo';
import Box from '@mui/material/Box';
import Container from '@mui/material/Container';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogActions from '@mui/material/DialogActions';
import Tooltip from '@mui/material/Tooltip';
import Switch from '@mui/material/Switch';
import IconButton from '@mui/material/IconButton';
import Collapse from '@mui/material/Collapse';
import { QRCodeSVG } from 'qrcode.react';
import { Avatar } from '../components/profile/Avatar';
import { Icon } from '../components/Icon';
import { useAuth } from '../contexts/AuthContext';
import { useNetwork } from '../contexts/NetworkContext';
import { resolveAssetUrl } from '../lib/domains';
import { parseOtpAuthUrl, formatSecret } from '../lib/otpauth';
import { isPasswordPolicyOk } from '../components/StrengthMeter';
import * as profileApi from '../lib/api/profile';
import * as authApi from '../lib/api/auth';

function Card({ title, subtitle, danger, children }) {
  return (
    <Box sx={{
      borderRadius: 3, p: { xs: 2.5, sm: 3.5 },
      border: 1, borderColor: danger ? 'error.main' : 'divider',
      bgcolor: 'background.paper', boxShadow: '0 6px 20px rgba(15,23,42,.04)',
    }}>
      <Stack spacing={0.25} sx={{ mb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 700, color: danger ? 'error.main' : 'text.primary' }}>{title}</Typography>
        {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
      </Stack>
      {children}
    </Box>
  );
}

export function ProfileScreen({ t, mode, lang, onToggleMode, onToggleLang }) {
  const router = useRouter();
  const { user, setUser, logout, syncBeforeSignOut } = useAuth();
  const { isOnline } = useNetwork();
  const fileRef = useRef(null);

  const [name, setName] = useState('');
  const [avatarFile, setAvatarFile] = useState(null);
  const [savingAbout, setSavingAbout] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletePendingLoss, setDeletePendingLoss] = useState(0);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Two-factor authentication. `tfaConfirmTarget` (true/false) is set while
  // the enable/disable confirm dialog is open; `tfaSetup` holds the parsed
  // otpauth:// details once enabling succeeds, driving the QR dialog.
  const [tfaConfirmTarget, setTfaConfirmTarget] = useState(null);
  const [tfaBusy, setTfaBusy] = useState(false);
  const [tfaSetup, setTfaSetup] = useState(null);
  const [tfaManualOpen, setTfaManualOpen] = useState(false);

  useEffect(() => { setName(user?.name || ''); }, [user]);

  const initials = (user?.name || user?.email || '?').trim().charAt(0).toUpperCase();

  const onPickAvatar = (e) => {
    const file = e.target.files?.[0];
    if (file) setAvatarFile(file);
  };

  const saveAbout = async (ev) => {
    ev.preventDefault();
    setSavingAbout(true);
    setError('');
    try {
      await profileApi.updateProfile({ name, avatar: avatarFile || undefined });
      const fresh = await profileApi.getProfile();
      setUser(fresh?.data || null);
      setAvatarFile(null);
      setToast(t.pSavedToast);
    } catch (err) {
      setError(err.message || t.errGeneric);
    } finally {
      setSavingAbout(false);
    }
  };

  const savePassword = async (ev) => {
    ev.preventDefault();
    if (!newPassword) return;
    setError('');
    if (!isPasswordPolicyOk(newPassword)) { setError(t.weakPass); return; }
    setSavingPassword(true);
    try {
      await authApi.changePassword(newPassword);
      setNewPassword('');
      setToast(t.pPasswordChanged);
    } catch (err) {
      setError(err?.code === 9 ? t.insecurePass : (err.message || t.errGeneric));
    } finally {
      setSavingPassword(false);
    }
  };

  const deleteAccount = async () => {
    // §6.16: deleting the account wipes this device's copy too, so push
    // queued offline edits first and warn about whatever is still unsent.
    const pending = await syncBeforeSignOut();
    if (pending > 0) {
      setConfirmDelete(false);
      setDeletePendingLoss(pending);
      return;
    }
    await doDelete();
  };

  const doDelete = async () => {
    try {
      await profileApi.deleteProfile();
    } finally {
      setConfirmDelete(false);
      setDeletePendingLoss(0);
      await logout();
      router.push('/login');
    }
  };

  const confirmTfa = async () => {
    const target = tfaConfirmTarget;
    setTfaBusy(true);
    setError('');
    try {
      const res = await authApi.setTfa(target);
      const fresh = await profileApi.getProfile();
      setUser(fresh?.data || null);
      if (target) {
        setTfaManualOpen(false);
        setTfaSetup({ url: res?.data?.url || '', ...parseOtpAuthUrl(res?.data?.url || '') });
      } else {
        setToast(t.pTfaDisabledToast);
      }
    } catch (err) {
      setError(err.message || t.errGeneric);
    } finally {
      setTfaBusy(false);
      setTfaConfirmTarget(null);
    }
  };

  const closeTfaSetup = () => {
    setTfaSetup(null);
    setToast(t.pTfaEnabledToast);
  };

  return (
    <Box sx={{
      flex: 1, position: 'relative', bgcolor: 'background.default',
      backgroundImage: mode === 'dark'
        ? 'radial-gradient(1000px 600px at 90% 0%, rgba(25,118,210,.10), transparent 60%)'
        : 'radial-gradient(1000px 600px at 90% 0%, rgba(144,202,249,.18), transparent 60%)',
    }}>
      <NextSeo title={t.pSeoTitlePrefix + (user?.name || user?.email || '')} noindex nofollow />
      <Container maxWidth="sm" sx={{ py: { xs: 3, sm: 5 } }}>
        <Stack spacing={3}>
          {error && <Alert severity="error" variant="outlined" sx={{ borderRadius: 2 }}>{error}</Alert>}

          <Card title={t.pSecAbout} subtitle={t.pSecAboutSub}>
            <Box component="form" onSubmit={saveAbout}>
              <Stack spacing={2.5}>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Avatar src={avatarFile ? URL.createObjectURL(avatarFile) : resolveAssetUrl(user?.avatar)} initials={initials} size={72} ring
                          editable={isOnline} onEdit={() => isOnline && fileRef.current?.click()} />
                  <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPickAvatar} disabled={!isOnline} />
                  <Stack spacing={0}>
                    <Typography sx={{ fontWeight: 600 }}>{user?.email}</Typography>
                    <Typography variant="caption" color="text.secondary">{isOnline ? t.pAvatarChange : t.offlineDisabledHint}</Typography>
                  </Stack>
                </Stack>
                <TextField label={t.pName} value={name} onChange={(e) => setName(e.target.value)} fullWidth disabled={!isOnline} />
                <Tooltip title={isOnline ? '' : t.offlineDisabledHint}>
                  <span>
                    <Button type="submit" disabled={savingAbout || !isOnline} variant="contained" disableElevation
                            sx={{ textTransform: 'none', borderRadius: 2, alignSelf: 'flex-start' }}>{t.pSave}</Button>
                  </span>
                </Tooltip>
              </Stack>
            </Box>
          </Card>

          <Card title={t.pSecSecurity} subtitle={t.pSecSecuritySub}>
            <Box component="form" onSubmit={savePassword}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField type="password" label={t.pNewPassword} value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)} fullWidth disabled={!isOnline} />
                <Tooltip title={isOnline ? '' : t.offlineDisabledHint}>
                  <span>
                    <Button type="submit" disabled={savingPassword || !newPassword || !isOnline} variant="outlined"
                            sx={{ textTransform: 'none', borderRadius: 2, whiteSpace: 'nowrap' }}>{t.pChangePassword}</Button>
                  </span>
                </Tooltip>
              </Stack>
            </Box>
          </Card>

          <Card title={t.pTfaTitle} subtitle={t.pTfaSub}>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Typography sx={{ fontSize: 14.5, fontWeight: 500 }}>
                {user?.is_2fa ? t.pTfaEnabled : t.pTfaDisabled}
              </Typography>
              <Tooltip title={isOnline ? '' : t.offlineDisabledHint}>
                <span>
                  <Switch checked={!!user?.is_2fa} disabled={!isOnline || tfaBusy}
                    onChange={(e) => setTfaConfirmTarget(e.target.checked)} />
                </span>
              </Tooltip>
            </Stack>
          </Card>

          <Card title={t.pSecPrefs} subtitle={t.pSecPrefsSub}>
            <Stack spacing={2}>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography sx={{ fontSize: 14.5, fontWeight: 500 }}>{t.pLanguage}</Typography>
                <TextField select size="small" value={lang} onChange={() => onToggleLang()} sx={{ minWidth: 160 }}>
                  <MenuItem value="en">English</MenuItem>
                  <MenuItem value="ru">Русский</MenuItem>
                </TextField>
              </Stack>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography sx={{ fontSize: 14.5, fontWeight: 500 }}>{t.pTheme}</Typography>
                <TextField select size="small" value={mode} onChange={() => onToggleMode()} sx={{ minWidth: 160 }}>
                  <MenuItem value="light">{t.pThemeLight}</MenuItem>
                  <MenuItem value="dark">{t.pThemeDark}</MenuItem>
                </TextField>
              </Stack>
            </Stack>
          </Card>

          <Card title={t.pSecDanger} subtitle={t.pSecDangerSub} danger>
            <Stack direction="row" alignItems="center" justifyContent="space-between">
              <Stack spacing={0.25}>
                <Typography sx={{ fontSize: 14.5, fontWeight: 500 }}>{t.pDelete}</Typography>
                <Typography variant="caption" color="text.secondary">{t.pDeleteHint}</Typography>
              </Stack>
              <Tooltip title={isOnline ? '' : t.offlineDisabledHint}>
                <span>
                  <Button variant="outlined" color="error" disabled={!isOnline} onClick={() => setConfirmDelete(true)} sx={{ textTransform: 'none', borderRadius: 2 }}>{t.pDelete}</Button>
                </span>
              </Tooltip>
            </Stack>
          </Card>
        </Stack>
      </Container>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} PaperProps={{ sx: { borderRadius: 3, p: 1 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>{t.pDeleteConfirmT}</DialogTitle>
        <DialogContent><DialogContentText>{t.pDeleteConfirmB}</DialogContentText></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDelete(false)} sx={{ textTransform: 'none' }}>{t.pCancel}</Button>
          <Button onClick={deleteAccount} variant="contained" color="error" disableElevation sx={{ textTransform: 'none', borderRadius: 2 }}>{t.pDelete}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={deletePendingLoss > 0} onClose={() => setDeletePendingLoss(0)} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3, p: 1 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>{t.signOutPendingTitle}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 1.5 }}>{t.pDeletePendingBody}</DialogContentText>
          <Typography sx={{ fontWeight: 600 }}>{t.signOutPendingCount}: {deletePendingLoss}</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeletePendingLoss(0)} autoFocus sx={{ textTransform: 'none', fontWeight: 600 }}>
            {t.pDeletePendingStay}
          </Button>
          <Button onClick={doDelete} color="error" variant="contained" disableElevation sx={{ textTransform: 'none', fontWeight: 600, borderRadius: 2 }}>
            {t.pDeletePendingDiscard}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={tfaConfirmTarget !== null} onClose={() => (tfaBusy ? null : setTfaConfirmTarget(null))} PaperProps={{ sx: { borderRadius: 3, p: 1 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>{tfaConfirmTarget ? t.pTfaEnableConfirmT : t.pTfaDisableConfirmT}</DialogTitle>
        <DialogContent><DialogContentText>{tfaConfirmTarget ? t.pTfaEnableConfirmB : t.pTfaDisableConfirmB}</DialogContentText></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setTfaConfirmTarget(null)} disabled={tfaBusy} sx={{ textTransform: 'none' }}>{t.pCancel}</Button>
          <Button onClick={confirmTfa} disabled={tfaBusy} variant="contained" disableElevation
                  color={tfaConfirmTarget ? 'primary' : 'error'} sx={{ textTransform: 'none', borderRadius: 2 }}>
            {tfaConfirmTarget ? t.pTfaEnableAction : t.pTfaDisableAction}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!tfaSetup} onClose={closeTfaSetup} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3, p: 1 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>{t.pTfaScanTitle}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} alignItems="center">
            <DialogContentText sx={{ textAlign: 'center' }}>{t.pTfaScanBody}</DialogContentText>
            {tfaSetup?.url && (
              <Box sx={{ bgcolor: '#fff', p: 2, borderRadius: 2, lineHeight: 0 }}>
                <QRCodeSVG value={tfaSetup.url} size={200} bgColor="#ffffff" fgColor="#000000" level="M" />
              </Box>
            )}
            <Button onClick={() => setTfaManualOpen((v) => !v)} variant="text" size="small"
                    sx={{ textTransform: 'none' }}>{t.pTfaManualEntry}</Button>
            <Collapse in={tfaManualOpen} sx={{ width: '100%' }}>
              <Stack spacing={1.25} sx={{ width: '100%', p: 1.5, borderRadius: 2, bgcolor: 'action.hover' }}>
                <Stack spacing={0.25}>
                  <Typography variant="caption" color="text.secondary">{t.pTfaAccount}</Typography>
                  <Typography sx={{ fontSize: 13.5, wordBreak: 'break-all' }}>{tfaSetup?.issuer ? tfaSetup.issuer + ': ' : ''}{tfaSetup?.account}</Typography>
                </Stack>
                <Stack spacing={0.25}>
                  <Typography variant="caption" color="text.secondary">{t.pTfaSecretKey}</Typography>
                  <Stack direction="row" alignItems="center" spacing={0.5}>
                    <Typography sx={{ fontSize: 14, fontFamily: 'JetBrains Mono, monospace', wordBreak: 'break-all', flex: 1 }}>
                      {formatSecret(tfaSetup?.secret)}
                    </Typography>
                    <IconButton size="small" onClick={() => navigator.clipboard?.writeText(tfaSetup?.secret || '')}>
                      <Icon d="M9 9h10v10H9zM5 15V5h10" size={16} sw={1.8} />
                    </IconButton>
                  </Stack>
                </Stack>
              </Stack>
            </Collapse>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={closeTfaSetup} variant="contained" disableElevation fullWidth sx={{ textTransform: 'none', borderRadius: 2 }}>{t.pTfaDone}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!toast} autoHideDuration={2200} onClose={() => setToast('')} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="success" variant="filled" sx={{ borderRadius: 2 }}>{toast}</Alert>
      </Snackbar>
    </Box>
  );
}
