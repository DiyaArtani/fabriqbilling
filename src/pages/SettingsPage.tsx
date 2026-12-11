import React, { useEffect, useState } from 'react';
import { Save, Trash2, Upload } from 'lucide-react';
import type { BusinessSettings, SequenceState } from '../types/challan';
import { api } from '../services/api';
import { useBusiness } from '../context/BusinessContext';

interface SettingsPageProps {
  settings: BusinessSettings;
  sequence: SequenceState;
  onUpdated: (settings: BusinessSettings, sequence: SequenceState) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  sequence,
  onUpdated,
  onToast,
}) => {
  const { businessId } = useBusiness();
  const [businessName, setBusinessName] = useState(settings.businessName);
  const [tagline, setTagline] = useState(settings.tagline);
  const [address, setAddress] = useState(settings.address);
  const [proprietorName, setProprietorName] = useState(settings.proprietorName);
  const [signatoryTitle, setSignatoryTitle] = useState(settings.signatoryTitle);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(settings.logoDataUrl);
  const [defaultItemRows, setDefaultItemRows] = useState(String(settings.defaultItemRows || 15));
  const [startingNumber, setStartingNumber] = useState(String(sequence.startingNumber));
  const [confirmSeqChange, setConfirmSeqChange] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setBusinessName(settings.businessName);
    setTagline(settings.tagline);
    setAddress(settings.address);
    setProprietorName(settings.proprietorName);
    setSignatoryTitle(settings.signatoryTitle);
    setLogoDataUrl(settings.logoDataUrl);
    setDefaultItemRows(String(settings.defaultItemRows || 15));
    setStartingNumber(String(sequence.startingNumber));
    setConfirmSeqChange(false);
  }, [settings, sequence]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('Please upload a PNG, JPG, SVG, or WebP image file.', 'error');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      onToast('Logo file must be under 3 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUrl = reader.result;
      const img = new Image();
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const w = Math.max(1, Math.round((img.width || maxDim) * scale));
        const h = Math.max(1, Math.round((img.height || maxDim) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          setLogoDataUrl(canvas.toDataURL('image/png'));
        } else {
          setLogoDataUrl(rawDataUrl);
        }
      };
      img.onerror = () => {
        setLogoDataUrl(rawDataUrl);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  };

  const sequenceStarted = sequence.lastAllocatedNumber !== null;
  const startingNumberChanged = Number(startingNumber) !== sequence.startingNumber;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (!businessId) throw new Error('Business context is not ready.');
      const res = await api.updateSettings(businessId, {
        settings: {
          businessName,
          tagline,
          address,
          proprietorName,
          signatoryTitle,
          logoDataUrl,
          defaultItemRows: Number(defaultItemRows) || 15,
        },
        startingNumber: Number(startingNumber),
        confirmStartingNumberChange: confirmSeqChange,
      });
      onUpdated(res.settings, res.sequence);
      setConfirmSeqChange(false);
      onToast('Settings saved permanently.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update settings';
      setError(msg);
      onToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {error && <div className="alert-banner alert-error">{error}</div>}

      {/* Business Details & Logo */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Business Details & Logo</h3>
            <p className="panel-subtitle">
              Controls the header, address, signature block, and logo on all new challans and exports
            </p>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="form-grid-2">
            <div className="field">
              <label className="field-label">Business Name (Red Header)</label>
              <input
                className="input"
                required
                placeholder="e.g. Acme Textiles"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">Business Tagline</label>
              <input
                className="input"
                placeholder="e.g. Quality Fabrics & Processing"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">Business Address</label>
              <input
                className="input"
                placeholder="e.g. 12 Industrial Area, Mumbai 400001"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">Proprietor / Firm Name (Signature)</label>
              <input
                className="input"
                placeholder="e.g. Rajesh Patel"
                value={proprietorName}
                onChange={(e) => setProprietorName(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">Authorised Signatory Label</label>
              <input
                className="input"
                placeholder="e.g. Authorised Signatory/Prop"
                value={signatoryTitle}
                onChange={(e) => setSignatoryTitle(e.target.value)}
              />
            </div>
          </div>

          <div
            style={{
              padding: 16,
              border: '1px solid var(--border-hairline)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              {logoDataUrl ? (
                <img
                  src={logoDataUrl}
                  alt="Uploaded Business Logo"
                  style={{
                    width: 68,
                    height: 68,
                    objectFit: 'contain',
                    backgroundColor: '#ffffff',
                    border: '1px solid var(--border-strong)',
                    borderRadius: 6,
                    padding: 4,
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 68,
                    height: 68,
                    border: '1px dashed var(--border-strong)',
                    borderRadius: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    backgroundColor: '#ffffff',
                  }}
                >
                  No Logo
                </div>
              )}
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>Business Logo</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  PNG or JPG recommended (max 2 MB). Appears in all future challan previews, PDFs, and Excel files.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} />
                <span>{logoDataUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleLogoUpload}
                  style={{ display: 'none' }}
                />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  onClick={() => setLogoDataUrl(null)}
                >
                  <Trash2 size={14} />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sequential Challan Numbering */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Challan Sequential Numbering</h3>
            <p className="panel-subtitle">
              Atomic, permanent sequence counter · Numbers never repeat or reset even if challans are deleted
            </p>
          </div>
        </div>
        <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-grid-3">
            <div className="field">
              <label className="field-label">Starting Challan Number</label>
              <input
                type="number"
                min="1"
                className="input mono"
                value={startingNumber}
                onChange={(e) => setStartingNumber(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="field-label">Last Allocated Number</label>
              <input
                className="input mono"
                readOnly
                disabled
                value={
                  sequence.lastAllocatedNumber !== null
                    ? String(sequence.lastAllocatedNumber)
                    : 'None issued yet'
                }
              />
            </div>

            <div className="field">
              <label className="field-label">Next Available Number</label>
              <input
                className="input mono"
                readOnly
                disabled
                value={String(sequence.nextAvailableNumber)}
                style={{ fontWeight: 700 }}
              />
            </div>
          </div>

          {sequenceStarted && startingNumberChanged && (
            <div className="alert-banner alert-warning" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
              <div>
                <strong>Administrator Confirmation Required:</strong> Challan numbers up to{' '}
                <strong>#{sequence.lastAllocatedNumber}</strong> have already been issued. You may only advance the starting number forward.
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={confirmSeqChange}
                  onChange={(e) => setConfirmSeqChange(e.target.checked)}
                />
                <span>I confirm updating the starting challan number without reusing past numbers.</span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Document Settings */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h3 className="panel-title">Document Format Settings</h3>
            <p className="panel-subtitle">Standard export defaults for challan PDF and Excel exports</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="form-grid-3">
            <div className="field">
              <label className="field-label">Paper Size & Orientation</label>
              <input className="input" readOnly disabled value="A4 · Portrait" />
            </div>
            <div className="field">
              <label className="field-label">Date Format & Currency</label>
              <input className="input" readOnly disabled value="DD/MM/YYYY · INR (₹)" />
            </div>
            <div className="field">
              <label className="field-label">Default Item Rows</label>
              <input
                type="number"
                min="5"
                max="50"
                className="input tabular-nums"
                value={defaultItemRows}
                onChange={(e) => setDefaultItemRows(e.target.value)}
              />
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Save size={16} />
          <span>{saving ? 'Saving Settings...' : 'Save Settings'}</span>
        </button>
      </div>
    </form>
  );
};
