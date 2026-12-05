import React, { useState, useEffect } from 'react';
import { ShieldCheck, ShieldAlert, XCircle, Search, ArrowLeft } from 'lucide-react';
import { VireleoLogo } from '../components/Brand';
import { apiFetch } from '../lib/api';

interface VerifyResult {
  status: 'Valid' | 'Revoked' | 'Invalid';
  certificateId?: string;
  holderName?: string;
  internshipRole?: string;
  department?: string;
  issueDate?: string;
}

export function PublicVerifyPage({
  initialCertId,
  onBack,
}: {
  initialCertId?: string;
  onBack: () => void;
}) {
  const [certInput, setCertInput] = useState(initialCertId || '');
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [loading, setLoading] = useState(false);

  const runVerify = async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) return;
    setLoading(true);
    try {
      const data = await apiFetch<VerifyResult>(`/public/certificates/${encodeURIComponent(trimmed)}`);
      setResult(data);
    } catch {
      setResult({ status: 'Invalid' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCertId) {
      runVerify(initialCertId);
    }
  }, [initialCertId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    runVerify(certInput);
  };

  return (
    <div className="min-h-screen bg-[#F6F8FC] flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 h-16 flex items-center justify-between gap-8">
        <VireleoLogo dark={false} />
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:text-slate-900 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Portal
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-xl space-y-6">
          <div className="text-center space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
              Certificate Verification Registry
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Verify the authenticity of an official VIRELEO Internship Completion Certificate using its
              unique ID or QR verification link.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <label className="block text-xs font-medium text-slate-700">Certificate ID</label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={certInput}
                onChange={(e) => setCertInput(e.target.value)}
                placeholder="e.g., VRL-CERT-2026-HQ8419"
                className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-lg focus:border-[#2563EB] outline-none"
              />
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
              >
                <Search className="w-4 h-4" />
                {loading ? 'Checking...' : 'Verify ID'}
              </button>
            </div>

            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 pt-1">
              <span>Sample IDs:</span>
              <button
                type="button"
                onClick={() => {
                  setCertInput('VRL-CERT-2026-HQ8419');
                  runVerify('VRL-CERT-2026-HQ8419');
                }}
                className="font-mono text-[#2563EB] hover:underline"
              >
                VRL-CERT-2026-HQ8419 (Valid)
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  setCertInput('VRL-CERT-2025-REV001');
                  runVerify('VRL-CERT-2025-REV001');
                }}
                className="font-mono text-amber-700 hover:underline"
              >
                VRL-CERT-2025-REV001 (Revoked)
              </button>
            </div>
          </form>

          {result && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start gap-3.5">
                {result.status === 'Valid' ? (
                  <ShieldCheck className="w-7 h-7 text-emerald-600 shrink-0 mt-0.5" />
                ) : result.status === 'Revoked' ? (
                  <ShieldAlert className="w-7 h-7 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-7 h-7 text-red-600 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-display text-lg font-bold text-slate-900">
                    {result.status === 'Valid'
                      ? 'Valid Certificate'
                      : result.status === 'Revoked'
                      ? 'Certificate Revoked'
                      : 'Invalid Certificate ID'}
                  </div>
                  <p className="text-sm text-slate-600 mt-0.5">
                    {result.status === 'Valid'
                      ? 'This certificate was officially issued by VIRELEO and remains active.'
                      : result.status === 'Revoked'
                      ? 'This certificate record exists but has been formally revoked by VIRELEO administration.'
                      : 'No matching VIRELEO certificate was found for the provided identifier.'}
                  </p>
                </div>
              </div>

              {result.status !== 'Invalid' && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Certificate Holder</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">{result.holderName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Internship Role</dt>
                    <dd className="font-semibold text-slate-900 mt-0.5">{result.internshipRole}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Certificate ID</dt>
                    <dd className="font-mono text-slate-800 mt-0.5">{result.certificateId}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Issue Date</dt>
                    <dd className="font-mono text-slate-800 mt-0.5">{result.issueDate}</dd>
                  </div>
                </dl>
              )}

              <p className="text-xs text-slate-400 pt-2 border-t border-slate-100">
                To protect intern privacy, this registry displays only verification status, holder name, role, and issue date.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
