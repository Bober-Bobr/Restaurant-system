import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router-dom';
import { vinviteService } from './api';
import { useViT, type ViKey } from './i18n';
import { useVInviteStore } from './store';
import { getTemplate } from './templates';
import { EditorShell } from './editor/EditorShell';
import { useEd } from './editor/strings';
import { LOCALES, type RichDesignData } from './templates/types';

// ── Template designer: /template-designer/:templateId (system admins) ────────
// Edits a BUILT-IN rich template's design: the saved config becomes the
// template's new default for cards, previews and every newly created
// invitation. Reuses the invitation editor.
export const ViTemplateDesignerPage = () => {
  const { templateId = '' } = useParams();
  const t = useViT();
  const e = useEd();
  const queryClient = useQueryClient();
  const isSystemAdmin = useVInviteStore((s) => s.user?.role === 'SYSTEM_ADMIN');
  const template = getTemplate(templateId);

  const overridesQuery = useQuery({
    queryKey: ['vi-tpl-overrides'],
    queryFn: () => vinviteService.listTemplateOverrides(),
  });

  const [design, setDesign] = useState<RichDesignData | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    if (!template || !overridesQuery.data || design) return;
    const override = overridesQuery.data.find((o) => o.templateId === template.id);
    setDesign({
      templateId: template.id,
      languages: [...LOCALES],
      config: structuredClone(override?.config ?? template.defaultConfig) as Record<string, unknown>,
    });
  }, [template, overridesQuery.data, design]);

  const saveMutation = useMutation({
    mutationFn: () => vinviteService.saveTemplateOverride(templateId, design!.config),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vi-tpl-overrides'] });
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 1800);
    },
  });

  if (!isSystemAdmin || !template) return <Navigate to="/templates" replace />;

  if (!design) return <div style={{ display: 'flex', justifyContent: 'center', padding: 80 }}><span className="vi-spinner" /></div>;

  // The same editor, saved by a button: what is saved here becomes the starting
  // point of every NEW invitation, so it must not happen on a stray keystroke.
  return (
    <EditorShell
      design={design} onChange={setDesign} backTo="/templates" name={t(template.nameKey as ViKey)}
      status={saveMutation.isError ? { text: e('save_failed'), bad: true } : { text: savedFlash ? `✓ ${t('saved')}` : '' }}
      action={(
        <button type="button" className="vi-btn vi-btn-primary" disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
          {saveMutation.isPending ? t('saving') : t('save')}
        </button>
      )}
    />
  );
};
