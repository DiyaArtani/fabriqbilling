import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Eye,
  LogIn,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { RegisteredBusiness } from '../types/challan';
import { api } from '../services/api';
import { formatINR, formatNumberIN } from '../utils/formatters';

interface AdminPageProps {
  onLoginAsBusiness: (business: RegisteredBusiness) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminPage: React.FC<AdminPageProps> = ({
  onLoginAsBusiness,
  onToast,
}) => {
  const [businesses, setBusinesses] = useState<RegisteredBusiness[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Inactive'>('all');

  const [detailBusiness, setDetailBusiness] = useState<RegisteredBusiness | null>(null);
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingBiz, setEditingBiz] = useState<RegisteredBusiness | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [businessName, setBusinessName] = useState('');
  const [proprietorName, setProprietorName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [address, setAddress] = useState('');
  const [tagline, setTagline] = useState('');
  const [signatoryTitle, setSignatoryTitle] = useState('Authorised Signatory/Prop');
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');

  const loadBusinesses = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const list = await api.listRegisteredBusinesses();
      setBusinesses(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load registered businesses.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBusinesses();
  }, [loadBusinesses]);

  const stats = useMemo(() => {
    const active = businesses.filter((b) => b.status === 'Active').length;
    const totalChallans = businesses.reduce((sum, b) => sum + (b.challansCount || 0), 0);
    const totalBilled = businesses.reduce((sum, b) => sum + (b.totalBilledAmount || 0), 0);
    return {
      total: businesses.length,
      active,
      inactive: businesses.length - active,
      totalChallans,
      totalBilled,
    };
  }, [businesses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return businesses.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.businessName.toLowerCase().includes(q) ||
        b.proprietorName.toLowerCase().includes(q) ||
        b.ownerName.toLowerCase().includes(q) ||
        b.ownerEmail.toLowerCase().includes(q) ||
        b.contactNumber.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [businesses, search, statusFilter]);

  const openCreateModal = () => {
    setEditingBiz(null);
    setBusinessName('');
    setProprietorName('');
    setOwnerName('');
    setOwnerEmail('');
    setContactNumber('');
    setAddress('');
    setTagline('');
    setSignatoryTitle('Authorised Signatory/Prop');
    setStatus('Active');
    setFormError('');
    setFormModalOpen(true);
  };

  const openEditModal = (biz: RegisteredBusiness) => {
    setEditingBiz(biz);
    setBusinessName(biz.businessName);
    setProprietorName(biz.proprietorName);
    setOwnerName(biz.ownerName);
    setOwnerEmail(biz.ownerEmail);
    setContactNumber(biz.contactNumber);
    setAddress(biz.address);
    setTagline(biz.tagline);
    setSignatoryTitle(biz.signatoryTitle || 'Authorised Signatory/Prop');
    setStatus(biz.status);
    setFormError('');
    setFormModalOpen(true);
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      if (editingBiz) {
        await api.updateRegisteredBusiness(editingBiz.id, {
          businessName,
          proprietorName,
          ownerName,
          ownerEmail,
          contactNumber,
          address,
          tagline,
          signatoryTitle,
          status,
        });
        onToast(`Updated business "${businessName.trim()}".`, 'success');
      } else {
        await api.createRegisteredBusiness({
          businessName,
          proprietorName,
          ownerName,
          ownerEmail,
          contactNumber,
          address,
          tagline,
          signatoryTitle,
          status,
        });
        onToast(`Registered new business "${businessName.trim()}".`, 'success');
      }
      setFormModalOpen(false);
      await loadBusinesses();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save business.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={20} style={{ color: 'var(--accent-primary)' }} />
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>
              Website Users &amp; Usage Overview
            </h2>
          </div>
          <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Monitor all registered users and businesses, their platform usage, and log in as any user
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={loadBusinesses}
            disabled={loading}
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={openCreateModal}>
            <Plus size={16} />
            <span>Register Business</span>
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <div className="stat-card">
          <span className="stat-label">Registered Users / Businesses</span>
          <span className="stat-value">{stats.total}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Active Users</span>
          <span className="stat-value" style={{ color: '#065f46' }}>{stats.active}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Total Challans Created</span>
          <span className="stat-value">{formatNumberIN(stats.totalChallans, 0)}</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Total Billed Volume</span>
          <span className="stat-value">{formatINR(stats.totalBilled)}</span>
        </div>
      </div>

      {error && (
        <div className="alert-banner alert-error">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadBusinesses}>
            Retry
          </button>
        </div>
      )}

      {/* Directory Panel */}
      <div className="panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="filter-bar" style={{ flex: 1, minWidth: 260 }}>
            <div style={{ position: 'relative', flex: 1, maxWidth: 380 }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              />
              <input
                className="input"
                style={{ paddingLeft: 34 }}
                placeholder="Search business, proprietor, email, phone, address..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <select
              className="select"
              style={{ width: 150 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'Active' | 'Inactive')}
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state">
              <p className="empty-state-title">Loading registered businesses...</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty-state">
              <Building2 size={32} style={{ color: 'var(--text-muted)', marginBottom: 8 }} />
              <p className="empty-state-title">No registered businesses found</p>
              <p className="empty-state-desc">
                {businesses.length === 0
                  ? 'Businesses appear here automatically when users sign in or when you register one.'
                  : 'Try adjusting your search or status filter.'}
              </p>
            </div>
          ) : (
            <table className="soham-table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Owner / Email</th>
                  <th>Usage</th>
                  <th>Status</th>
                  <th>Last Activity</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((biz) => (
                  <tr key={biz.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {biz.logoDataUrl ? (
                            <img
                              src={biz.logoDataUrl}
                              alt={biz.businessName}
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 6,
                                objectFit: 'contain',
                                border: '1px solid var(--border-subtle)',
                                backgroundColor: '#fff',
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: 6,
                                backgroundColor: 'var(--bg-subtle)',
                                border: '1px solid var(--border-subtle)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: 13,
                                color: 'var(--accent-primary)',
                                flexShrink: 0,
                              }}
                            >
                              {(biz.businessName || 'B').charAt(0).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div style={{ fontWeight: 600 }}>{biz.businessName}</div>
                            {biz.tagline && (
                              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                {biz.tagline}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div>{biz.ownerName || '—'}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {biz.ownerEmail || '—'}
                        </div>
                        {biz.contactNumber && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {biz.contactNumber}
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          {formatNumberIN(biz.challansCount || 0, 0)} challans · {formatINR(biz.totalBilledAmount || 0)}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {formatNumberIN(biz.customersCount || 0, 0)} customers · {formatNumberIN(biz.itemsCount || 0, 0)} items
                        </div>
                      </td>
                      <td>
                        <span
                          className="badge"
                          style={
                            biz.status === 'Active'
                              ? {
                                  backgroundColor: '#ecfdf5',
                                  color: '#065f46',
                                  borderColor: '#a7f3d0',
                                }
                              : {
                                  backgroundColor: '#f3f4f6',
                                  color: '#4b5563',
                                  borderColor: '#d1d5db',
                                }
                          }
                        >
                          {biz.status}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {formatDateTime(biz.lastLoginAt || biz.updatedAt)}
                      </td>
                      <td>
                        <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setDetailBusiness(biz)}
                            title="View full business details"
                          >
                            <Eye size={14} />
                            <span>Details</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openEditModal(biz)}
                            title="Edit business record"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onLoginAsBusiness(biz)}
                            title={`Log in as ${biz.businessName}`}
                          >
                            <LogIn size={14} />
                            <span>Login as User</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Business Details Modal */}
      {detailBusiness && (
        <div className="soham-modal-backdrop" onClick={() => setDetailBusiness(null)}>
          <div className="soham-modal" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">
                Business Details · {detailBusiness.businessName}
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDetailBusiness(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="soham-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 12,
                  fontSize: 13,
                }}
              >
                <div>
                  <div className="field-label">Business Name</div>
                  <div style={{ fontWeight: 600 }}>{detailBusiness.businessName}</div>
                </div>
                <div>
                  <div className="field-label">Status</div>
                  <div>{detailBusiness.status}</div>
                </div>
                <div>
                  <div className="field-label">Proprietor Name</div>
                  <div>{detailBusiness.proprietorName || '—'}</div>
                </div>
                <div>
                  <div className="field-label">Tagline</div>
                  <div>{detailBusiness.tagline || '—'}</div>
                </div>
                <div>
                  <div className="field-label">Owner / Operator Name</div>
                  <div>{detailBusiness.ownerName || '—'}</div>
                </div>
                <div>
                  <div className="field-label">Owner Email</div>
                  <div>{detailBusiness.ownerEmail || '—'}</div>
                </div>
                <div>
                  <div className="field-label">Contact Number</div>
                  <div>{detailBusiness.contactNumber || '—'}</div>
                </div>
                <div>
                  <div className="field-label">Signatory Title</div>
                  <div>{detailBusiness.signatoryTitle || '—'}</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <div className="field-label">Address</div>
                  <div>{detailBusiness.address || '—'}</div>
                </div>
                <div
                  style={{
                    gridColumn: '1 / -1',
                    padding: 12,
                    borderRadius: 8,
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: 10,
                  }}
                >
                  <div>
                    <div className="field-label">Challans</div>
                    <div style={{ fontWeight: 700 }}>{formatNumberIN(detailBusiness.challansCount || 0, 0)}</div>
                  </div>
                  <div>
                    <div className="field-label">Total Billed</div>
                    <div style={{ fontWeight: 700 }}>{formatINR(detailBusiness.totalBilledAmount || 0)}</div>
                  </div>
                  <div>
                    <div className="field-label">Customers</div>
                    <div style={{ fontWeight: 700 }}>{formatNumberIN(detailBusiness.customersCount || 0, 0)}</div>
                  </div>
                  <div>
                    <div className="field-label">Items</div>
                    <div style={{ fontWeight: 700 }}>{formatNumberIN(detailBusiness.itemsCount || 0, 0)}</div>
                  </div>
                </div>
                <div>
                  <div className="field-label">Database Record ID</div>
                  <div className="mono" style={{ fontSize: 12 }}>{detailBusiness.id}</div>
                </div>
                <div>
                  <div className="field-label">Last Login</div>
                  <div>{formatDateTime(detailBusiness.lastLoginAt)}</div>
                </div>
                <div>
                  <div className="field-label">Registered At</div>
                  <div>{formatDateTime(detailBusiness.createdAt)}</div>
                </div>
                <div>
                  <div className="field-label">Last Updated</div>
                  <div>{formatDateTime(detailBusiness.updatedAt)}</div>
                </div>
              </div>
            </div>
            <div className="soham-modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDetailBusiness(null)}
              >
                Close
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const target = detailBusiness;
                  setDetailBusiness(null);
                  onLoginAsBusiness(target);
                }}
              >
                <LogIn size={15} />
                <span>Login as {detailBusiness.businessName}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Register / Edit Business Modal */}
      {formModalOpen && (
        <div className="soham-modal-backdrop" onClick={() => !saving && setFormModalOpen(false)}>
          <div className="soham-modal" style={{ maxWidth: 580 }} onClick={(e) => e.stopPropagation()}>
            <div className="soham-modal-header">
              <h3 className="soham-modal-title">
                {editingBiz ? `Edit ${editingBiz.businessName}` : 'Register New Business'}
              </h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => !saving && setFormModalOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <form onSubmit={handleSaveBusiness}>
              <div className="soham-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {formError && <div className="alert-banner alert-error">{formError}</div>}

                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="field">
                    <label className="field-label">Business Name *</label>
                    <input
                      className="input"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      placeholder="e.g. Soham Washers"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Proprietor Name</label>
                    <input
                      className="input"
                      value={proprietorName}
                      onChange={(e) => setProprietorName(e.target.value)}
                      placeholder="e.g. Soham Washers"
                    />
                  </div>
                </div>

                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="field">
                    <label className="field-label">Owner / Contact Name</label>
                    <input
                      className="input"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="e.g. Rajesh Patel"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Owner Email *</label>
                    <input
                      type="email"
                      className="input"
                      required
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      placeholder="owner@business.com"
                    />
                  </div>
                </div>

                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="field">
                    <label className="field-label">Contact Number</label>
                    <input
                      className="input"
                      value={contactNumber}
                      onChange={(e) => setContactNumber(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Status</label>
                    <select
                      className="select"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as 'Active' | 'Inactive')}
                    >
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label className="field-label">Address</label>
                  <input
                    className="input"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Business address"
                  />
                </div>

                <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div className="field">
                    <label className="field-label">Tagline</label>
                    <input
                      className="input"
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="Optional challan tagline"
                    />
                  </div>
                  <div className="field">
                    <label className="field-label">Signatory Title</label>
                    <input
                      className="input"
                      value={signatoryTitle}
                      onChange={(e) => setSignatoryTitle(e.target.value)}
                    />
                  </div>
                </div>
              </div>
              <div className="soham-modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving}
                  onClick={() => setFormModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingBiz ? 'Save Changes' : 'Register Business'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
