'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Edit3,
  MapPin,
  PlusCircle,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { TagInput } from '@/components/ui/TagInput';
import {
  createPreference,
  deletePreference,
  listPreferences,
  updatePreference,
} from '@/lib/api';
import { JobPreferenceInput, JobPreferenceRecord } from '@/types';

const EXPERIENCE_LEVELS = [
  'Internship',
  'Entry Level',
  'Mid-Level',
  'Senior',
  'Lead / Principal',
];

const EMPTY_FORM: JobPreferenceInput = {
  title: '',
  targetRoles: [],
  skills: [],
  preferredLocations: [],
  experienceLevel: 'Mid-Level',
  experienceYears: null,
};

export default function JobPreferencesPage() {
  const [preferences, setPreferences] = useState<JobPreferenceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<JobPreferenceInput>(EMPTY_FORM);
  const [yearsInput, setYearsInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [alert, setAlert] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null
  );
  const [deleteTarget, setDeleteTarget] = useState<JobPreferenceRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPreferences = async () => {
    setLoading(true);
    try {
      const items = await listPreferences();
      setPreferences(items);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to load job preferences.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreferences();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setYearsInput('');
  };

  const handleEdit = (pref: JobPreferenceRecord) => {
    setEditingId(pref.id);
    setForm({
      title: pref.title,
      targetRoles: pref.targetRoles,
      skills: pref.skills,
      preferredLocations: pref.preferredLocations,
      experienceLevel: pref.experienceLevel || 'Mid-Level',
      experienceYears: pref.experienceYears,
    });
    setYearsInput(pref.experienceYears !== null ? String(pref.experienceYears) : '');
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAlert(null);

    if (form.targetRoles.length === 0) {
      setAlert({ variant: 'error', message: 'Please add at least one target job role.' });
      return;
    }
    if (form.skills.length === 0) {
      setAlert({ variant: 'error', message: 'Please add at least one technical skill.' });
      return;
    }

    let parsedYears: number | null = null;
    if (yearsInput.trim() !== '') {
      const n = Number(yearsInput);
      if (!Number.isInteger(n) || n < 0 || n > 60) {
        setAlert({
          variant: 'error',
          message: 'Years of experience must be a whole number between 0 and 60.',
        });
        return;
      }
      parsedYears = n;
    }

    const payload: JobPreferenceInput = {
      title: form.title.trim() || 'Job Search Profile',
      targetRoles: form.targetRoles,
      skills: form.skills,
      preferredLocations: form.preferredLocations,
      experienceLevel: form.experienceLevel || null,
      experienceYears: parsedYears,
    };

    setSaving(true);
    try {
      if (editingId !== null) {
        const updated = await updatePreference(editingId, payload);
        setAlert({
          variant: 'success',
          message: `Updated preference profile "${updated.title}".`,
        });
      } else {
        const created = await createPreference(payload);
        setAlert({
          variant: 'success',
          message: `Created preference profile "${created.title}".`,
        });
      }
      resetForm();
      await loadPreferences();
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to save preferences.',
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setAlert(null);
    try {
      await deletePreference(deleteTarget.id);
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      const deletedTitle = deleteTarget.title;
      setDeleteTarget(null);
      await loadPreferences();
      setAlert({
        variant: 'success',
        message: `Deleted preference profile "${deletedTitle}".`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete preference profile.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const filteredPreferences = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return preferences;
    return preferences.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.targetRoles.some((r) => r.toLowerCase().includes(q)) ||
        p.skills.some((s) => s.toLowerCase().includes(q)) ||
        p.preferredLocations.some((l) => l.toLowerCase().includes(q))
    );
  }, [preferences, searchQuery]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Preferences"
        description="Configure target job roles, technical skills, preferred locations, and experience level."
      />

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Form */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              {editingId !== null ? 'Edit Preference Profile' : 'Create Preference Profile'}
            </h2>
            {editingId !== null ? (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
                Cancel Edit
              </button>
            ) : null}
          </div>

          <div className="mt-5 space-y-5">
            <div>
              <label htmlFor="prefTitle" className="block text-sm font-medium text-slate-700">
                Profile Name
              </label>
              <input
                id="prefTitle"
                type="text"
                value={form.title}
                onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="e.g., Full-Stack Engineering"
                maxLength={150}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <TagInput
              id="targetRoles"
              label="Target Job Roles"
              placeholder="e.g., Full-Stack Engineer, Backend Developer"
              helperText="Press Enter or comma to add multiple roles."
              values={form.targetRoles}
              onChange={(targetRoles) => setForm((prev) => ({ ...prev, targetRoles }))}
              required
            />

            <TagInput
              id="technicalSkills"
              label="Technical Skills"
              placeholder="e.g., TypeScript, Next.js, Node.js, MySQL"
              helperText="Press Enter or comma to add multiple skills."
              values={form.skills}
              onChange={(skills) => setForm((prev) => ({ ...prev, skills }))}
              required
            />

            <TagInput
              id="preferredLocations"
              label="Preferred Locations"
              placeholder="e.g., Remote, Bengaluru, Hyderabad"
              helperText="Optional. Leave empty if open to any location."
              values={form.preferredLocations}
              onChange={(preferredLocations) =>
                setForm((prev) => ({ ...prev, preferredLocations }))
              }
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="experienceLevel"
                  className="block text-sm font-medium text-slate-700"
                >
                  Experience Level
                </label>
                <select
                  id="experienceLevel"
                  value={form.experienceLevel || ''}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, experienceLevel: e.target.value || null }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  {EXPERIENCE_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="experienceYears"
                  className="block text-sm font-medium text-slate-700"
                >
                  Years of Experience
                </label>
                <input
                  id="experienceYears"
                  type="number"
                  min={0}
                  max={60}
                  value={yearsInput}
                  onChange={(e) => setYearsInput(e.target.value)}
                  placeholder="e.g., 3"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            {editingId !== null ? (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            ) : null}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <PlusCircle className="h-4 w-4" />
              {saving
                ? 'Saving...'
                : editingId !== null
                  ? 'Update Preference'
                  : 'Save Preference'}
            </button>
          </div>
        </form>

        {/* Saved Preferences List */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Saved Preference Profiles ({preferences.length})
              </h2>
              <p className="text-xs text-slate-500">
                Edit or remove saved job search profiles anytime.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search roles, skills, location..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              Loading preferences...
            </div>
          ) : filteredPreferences.length === 0 ? (
            <EmptyState
              icon={SlidersHorizontal}
              title={
                preferences.length === 0
                  ? 'No job preferences configured yet'
                  : 'No matching preferences'
              }
              description={
                preferences.length === 0
                  ? 'Add your target roles, technical skills, preferred locations, and experience level on the left.'
                  : 'Try adjusting your search query.'
              }
            />
          ) : (
            <div className="space-y-4">
              {filteredPreferences.map((pref) => (
                <div
                  key={pref.id}
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{pref.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {pref.experienceLevel || 'Level not specified'}
                        {pref.experienceYears !== null
                          ? ` • ${pref.experienceYears} yr${pref.experienceYears === 1 ? '' : 's'} experience`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleEdit(pref)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(pref)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div>
                      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                        <Briefcase className="h-3.5 w-3.5" />
                        Target Roles
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {pref.targetRoles.map((role) => (
                          <span
                            key={role}
                            className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                          >
                            {role}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Technical Skills
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {pref.skills.map((skill) => (
                          <span
                            key={skill}
                            className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    </div>

                    {pref.preferredLocations.length > 0 ? (
                      <div>
                        <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                          <MapPin className="h-3.5 w-3.5" />
                          Preferred Locations
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {pref.preferredLocations.map((loc) => (
                            <span
                              key={loc}
                              className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700"
                            >
                              {loc}
                            </span>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Preference Profile"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.title}"?`
            : ''
        }
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
