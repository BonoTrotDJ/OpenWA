import { useState, useEffect, useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
  type VisibilityState,
} from '@tanstack/react-table';
import {
  Plus,
  Copy,
  Trash2,
  Power,
  PowerOff,
  Eye,
  EyeOff,
  Loader2,
  X,
  Check,
  KeyRound,
  AlertTriangle,
  AlertCircle,
} from 'lucide-react';
import type { ApiKey } from '../services/api';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import {
  useApiKeysQuery,
  useActivateApiKeyMutation,
  useCreateApiKeyMutation,
  useDeleteApiKeyMutation,
  useRevokeApiKeyMutation,
  useRotateApiKeyMutation,
  useSessionsQuery,
} from '../hooks/queries';
import { PageHeader } from '../components/PageHeader';
import { copyToClipboard } from '../utils/clipboard';
import './ApiKeys.css';

const roleNames = ['admin', 'operator', 'viewer'] as const;

function useWindowSize() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const handleResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  return width;
}

const columnHelper = createColumnHelper<ApiKey>();

export function ApiKeys() {
  const { t } = useTranslation();
  useDocumentTitle(t('apiKeys.title'));
  const { data: apiKeys = [], isLoading: loading, isError: apiKeysError } = useApiKeysQuery();
  const { data: sessions = [], isLoading: sessionsLoading } = useSessionsQuery();
  const createMutation = useCreateApiKeyMutation();
  const deleteMutation = useDeleteApiKeyMutation();
  const activateMutation = useActivateApiKeyMutation();
  const revokeMutation = useRevokeApiKeyMutation();
  const rotateMutation = useRotateApiKeyMutation();
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [showModal, setShowModal] = useState(false);
  const [newKey, setNewKey] = useState({ name: '', role: 'operator', allowedSessions: [] as string[] });
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<'create' | 'rotate'>('create');
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'delete' | 'deactivate' | 'activate' | 'rotate';
    id: string;
    name: string;
  } | null>(null);

  const windowWidth = useWindowSize();
  const isMobile = windowWidth < 768;
  const isSmall = windowWidth < 640;
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  useEffect(() => {
    setColumnVisibility({ key: !isSmall, lastUsed: !isMobile });
  }, [isMobile, isSmall]);

  const sessionsById = useMemo(() => new Map(sessions.map(session => [session.id, session])), [sessions]);

  const handleCreate = async () => {
    if (!newKey.name) return;
    try {
      const created = await createMutation.mutateAsync({
        name: newKey.name,
        role: newKey.role,
        allowedSessions: newKey.role === 'admin' ? undefined : newKey.allowedSessions,
      });
      setCreatedKey(created.apiKey || null);
      setNewKey({ name: '', role: 'operator', allowedSessions: [] });
    } catch (err) {
      console.error('Failed to create:', err);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await revokeMutation.mutateAsync(id);
    } catch (err) {
      console.error('Failed to revoke:', err);
    }
  };

  const handleActivate = async (id: string) => {
    try {
      await activateMutation.mutateAsync(id);
    } catch (err) {
      console.error('Failed to activate:', err);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteMutation.mutateAsync(id);
    } catch (err) {
      console.error('Failed to delete:', err);
    }
  };

  const handleRotate = async (apiKey: ApiKey) => {
    try {
      const rotated = await rotateMutation.mutateAsync(apiKey.id);
      if (rotated.apiKey) {
        const currentApiKey = sessionStorage.getItem('openwa_api_key');
        if (currentApiKey && apiKey.role !== 'admin' && currentApiKey.substring(0, 12) === apiKey.keyPrefix) {
          sessionStorage.setItem('openwa_api_key', rotated.apiKey);
        }
        setModalMode('rotate');
        setCreatedKey(rotated.apiKey);
        setShowModal(true);
      }
    } catch (err) {
      console.error('Failed to rotate:', err);
    }
  };

  const confirmAndExecute = () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'delete') handleDelete(confirmAction.id);
    else if (confirmAction.type === 'deactivate') handleRevoke(confirmAction.id);
    else if (confirmAction.type === 'activate') handleActivate(confirmAction.id);
    else {
      const apiKey = apiKeys.find(item => item.id === confirmAction.id);
      if (apiKey) {
        void handleRotate(apiKey);
      }
    }
    setConfirmAction(null);
  };

  const toggleKeyVisibility = (id: string) => {
    setVisibleKeys(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopy = async (text: string, id: string) => {
    if (await copyToClipboard(text)) {
      setCopied(id);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  const canCreateKey = newKey.name.trim().length > 0;

  const toggleSessionForKey = (sessionId: string) => {
    setNewKey(prev => ({
      ...prev,
      allowedSessions: prev.allowedSessions.includes(sessionId)
        ? prev.allowedSessions.filter(id => id !== sessionId)
        : [...prev.allowedSessions, sessionId],
    }));
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: () => t('apiKeys.columns.name'),
        cell: info => {
          const apiKey = info.row.original;
          const allowedSessions = apiKey.role === 'admin' ? [] : (apiKey.allowedSessions ?? []);
          const scopeText =
            apiKey.role === 'admin'
              ? t('apiKeys.scope.allSessions')
              : allowedSessions.length > 0
                ? t('apiKeys.scope.selectedSessions', { count: allowedSessions.length })
                : t('apiKeys.scope.unassigned');
          const scopeTitle =
            allowedSessions.length > 0
              ? allowedSessions
                  .map(sessionId => {
                    const session = sessionsById.get(sessionId);
                    return session ? `${session.name}${session.phone ? ` · ${session.phone}` : ''}` : sessionId;
                  })
                  .join(', ')
              : undefined;

          return (
            <span className="name-cell">
              <span className="name-cell-title">{info.getValue()}</span>
              <span className="name-cell-subtitle" title={scopeTitle}>
                {scopeText}
              </span>
            </span>
          );
        },
      }),
      columnHelper.accessor('keyPrefix', {
        id: 'key',
        header: () => t('apiKeys.columns.key'),
        cell: info => {
          const apiKey = info.row.original;
          return (
            <span className="key-cell">
              <code>{visibleKeys.has(apiKey.id) ? apiKey.keyPrefix + '...' : apiKey.keyPrefix + '****'}</code>
              <button
                className="icon-btn-sm"
                onClick={() => toggleKeyVisibility(apiKey.id)}
                aria-label={visibleKeys.has(apiKey.id) ? t('common.hideApiKey') : t('common.showApiKey')}
              >
                {visibleKeys.has(apiKey.id) ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </span>
          );
        },
      }),
      columnHelper.accessor('role', {
        header: () => t('apiKeys.columns.role'),
        cell: info => <span className="permission-badge">{info.getValue()}</span>,
      }),
      columnHelper.accessor('isActive', {
        header: () => t('apiKeys.columns.status'),
        cell: info => (
          <span className={`status-badge ${info.getValue() ? 'active' : 'inactive'}`}>
            {info.getValue() ? t('apiKeys.statuses.active') : t('apiKeys.statuses.revoked')}
          </span>
        ),
      }),
      columnHelper.accessor('lastUsedAt', {
        id: 'lastUsed',
        header: () => t('apiKeys.columns.lastUsed'),
        cell: info => (
          <span className="last-used">
            {info.getValue() ? new Date(info.getValue()!).toLocaleDateString() : t('common.never')}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'actions',
        header: () => t('apiKeys.columns.actions'),
        cell: info => {
          const apiKey = info.row.original;
          return (
            <span className="actions-cell">
              {/* No per-row copy: the full key only exists once (post-creation modal); the row
                  only has the prefix, so a copy button here could only copy a useless fragment. */}
              {apiKey.isActive && apiKey.role !== 'admin' && (
                <button
                  className="icon-btn"
                  onClick={() => setConfirmAction({ type: 'rotate', id: apiKey.id, name: apiKey.name })}
                  title={t('apiKeys.actions.rotate')}
                >
                  <KeyRound size={16} />
                </button>
              )}
              {apiKey.isActive && (
                <button
                  className="icon-btn"
                  onClick={() => setConfirmAction({ type: 'deactivate', id: apiKey.id, name: apiKey.name })}
                  title={t('apiKeys.actions.deactivate')}
                >
                  <PowerOff size={16} />
                </button>
              )}
              {!apiKey.isActive && (
                <button
                  className="icon-btn"
                  onClick={() => setConfirmAction({ type: 'activate', id: apiKey.id, name: apiKey.name })}
                  title={t('apiKeys.actions.activate')}
                >
                  <Power size={16} />
                </button>
              )}
              <button
                className="icon-btn danger"
                onClick={() => setConfirmAction({ type: 'delete', id: apiKey.id, name: apiKey.name })}
                title={t('apiKeys.actions.delete')}
              >
                <Trash2 size={16} />
              </button>
            </span>
          );
        },
      }),
    ],
    [sessionsById, visibleKeys, t],
  );

  const table = useReactTable({
    data: apiKeys,
    columns,
    state: { columnVisibility },
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
  });

  if (loading) {
    return (
      <div
        className="api-keys-page"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '400px' }}
      >
        <Loader2 className="animate-spin" size={32} />
      </div>
    );
  }

  return (
    <div className="api-keys-page">
      <PageHeader
        title={t('apiKeys.title')}
        subtitle={t('apiKeys.subtitle')}
        actions={
          <button
            className="btn-primary"
            onClick={() => {
              setModalMode('create');
              setCreatedKey(null);
              setShowModal(true);
            }}
          >
            <Plus size={18} />
            {t('apiKeys.createBtn')}
          </button>
        }
      />

      {apiKeysError && (
        <div className="error-banner" role="alert">
          <AlertCircle size={20} />
          <span className="error-banner-text">{t('dashboard.loadError')}</span>
        </div>
      )}

      {showModal && (
        <div
          className="modal-overlay"
          onClick={() => {
            setShowModal(false);
            setCreatedKey(null);
            setModalMode('create');
          }}
        >
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {createdKey
                  ? modalMode === 'rotate'
                    ? t('apiKeys.rotatedTitle')
                    : t('apiKeys.createdTitle')
                  : t('apiKeys.modalTitle')}
              </h2>
              <button
                className="btn-icon"
                onClick={() => {
                  setShowModal(false);
                  setCreatedKey(null);
                  setModalMode('create');
                }}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              {createdKey ? (
                <div>
                  <p style={{ marginBottom: '1rem', color: 'var(--text-muted)' }}>
                    {modalMode === 'rotate' ? t('apiKeys.rotatedHint') : t('apiKeys.createdHint')}
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <code
                      style={{
                        flex: 1,
                        padding: '0.75rem',
                        background: 'var(--bg-secondary)',
                        borderRadius: '6px',
                        wordBreak: 'break-all',
                      }}
                    >
                      {createdKey}
                    </code>
                    <button className="btn-primary" onClick={() => void handleCopy(createdKey, 'modal')}>
                      {copied === 'modal' ? <Check size={16} /> : <Copy size={16} />}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <label>{t('common.name')}</label>
                  <input
                    type="text"
                    placeholder={t('apiKeys.namePlaceholder')}
                    value={newKey.name}
                    onChange={e => setNewKey({ ...newKey, name: e.target.value })}
                  />
                  <label>{t('common.role')}</label>
                  <select
                    value={newKey.role}
                    onChange={e =>
                      setNewKey({
                        ...newKey,
                        role: e.target.value,
                        allowedSessions: e.target.value === 'admin' ? [] : newKey.allowedSessions,
                      })
                    }
                  >
                    {roleNames.map(r => (
                      <option key={r} value={r}>
                        {t(`apiKeys.roles.${r}`)}
                      </option>
                    ))}
                  </select>

                  {newKey.role === 'admin' ? (
                    <div className="field-hint">{t('apiKeys.adminScopeHint')}</div>
                  ) : (
                    <>
                      <label>{t('apiKeys.allowedSessionsLabel')}</label>
                      <p className="field-hint">{t('apiKeys.allowedSessionsHint')}</p>
                      {sessionsLoading ? (
                        <div className="session-picker-state">{t('common.loading')}</div>
                      ) : sessions.length === 0 ? (
                        <div className="session-picker-state">{t('apiKeys.noSessionsAvailable')}</div>
                      ) : (
                        <div className="session-picker">
                          {sessions.map(session => {
                            const checked = newKey.allowedSessions.includes(session.id);
                            return (
                              <label key={session.id} className="session-option">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSessionForKey(session.id)}
                                />
                                <span className="session-option-content">
                                  <span className="session-option-title">{session.name}</span>
                                  <span className="session-option-meta">
                                    {session.id}
                                    {session.phone ? ` · ${session.phone}` : ''}
                                  </span>
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
            {!createdKey && (
              <div className="modal-footer">
                <button className="btn-secondary" onClick={() => setShowModal(false)}>
                  {t('common.cancel')}
                </button>
                <button
                  className="btn-primary"
                  onClick={handleCreate}
                  disabled={createMutation.isPending || !canCreateKey}
                >
                  {createMutation.isPending ? <Loader2 className="animate-spin" size={16} /> : t('common.create')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="api-keys-content">
        <div className="keys-table-container">
          {apiKeys.length === 0 ? (
            <div className="empty-table-state">
              <KeyRound size={48} strokeWidth={1} />
              <h3>{t('apiKeys.empty.title')}</h3>
              <p>{t('apiKeys.empty.description')}</p>
            </div>
          ) : (
            <table className="keys-table">
              <thead>
                {table.getHeaderGroups().map(headerGroup => (
                  <tr key={headerGroup.id} className="table-row header">
                    {headerGroup.headers.map(header => (
                      <th key={header.id}>
                        {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map(row => (
                  <tr key={row.id} className="table-row">
                    {row.getVisibleCells().map(cell => (
                      <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="permissions-reference">
          <h3>{t('apiKeys.rolesTitle')}</h3>
          <div className="permissions-list">
            {roleNames.map(r => (
              <div key={r} className="perm-item">
                <code>{r}</code>
                <span>{t(`apiKeys.roleDescriptions.${r}`)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {confirmAction && (
        <div className="modal-overlay" onClick={() => setConfirmAction(null)}>
          <div className="modal confirm-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {confirmAction.type === 'delete'
                  ? t('apiKeys.confirm.deleteTitle')
                  : confirmAction.type === 'deactivate'
                    ? t('apiKeys.confirm.deactivateTitle')
                    : confirmAction.type === 'activate'
                      ? t('apiKeys.confirm.activateTitle')
                      : t('apiKeys.confirm.rotateTitle')}
              </h2>
              <button className="btn-icon" onClick={() => setConfirmAction(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="confirm-icon-wrapper">
                <AlertTriangle size={48} className="confirm-warning-icon" />
              </div>
              <p className="confirm-message">
                <Trans
                  i18nKey={
                    confirmAction.type === 'delete'
                      ? 'apiKeys.confirm.deleteMessage'
                      : confirmAction.type === 'deactivate'
                        ? 'apiKeys.confirm.deactivateMessage'
                        : confirmAction.type === 'activate'
                          ? 'apiKeys.confirm.activateMessage'
                          : 'apiKeys.confirm.rotateMessage'
                  }
                  values={{ name: confirmAction.name }}
                  components={{ strong: <strong /> }}
                />
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setConfirmAction(null)}>
                {t('common.cancel')}
              </button>
              <button className="btn-danger" onClick={confirmAndExecute}>
                {confirmAction.type === 'delete'
                  ? t('apiKeys.confirm.delete')
                  : confirmAction.type === 'deactivate'
                    ? t('apiKeys.confirm.deactivate')
                    : confirmAction.type === 'activate'
                      ? t('apiKeys.confirm.activate')
                      : t('apiKeys.confirm.rotate')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
