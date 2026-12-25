import React from 'react';
import { Bug, CheckCircle2, CircleDashed, Code2, FlaskConical, GitBranch, PackageCheck, Rocket, ShieldCheck } from 'lucide-react';
import type { CodeStage } from '../types';
import { CODE_STAGE_META } from '../types';

export const CODE_STAGE_ICONS: Record<CodeStage, React.ComponentType<{ size?: number; className?: string }>> = {
  local: Code2,
  selftest: GitBranch,
  testing: FlaskConical,
  rework: Bug,
  staging: ShieldCheck,
  ready: PackageCheck,
  released: Rocket,
};

export function CodeStageIcon({ stage, size = 12 }: { stage?: CodeStage | null; size?: number }) {
  if (!stage) return <CircleDashed size={size} />;
  const Icon = CODE_STAGE_ICONS[stage];
  return <Icon size={size} />;
}

export function CodeStageVars(stage: CodeStage): React.CSSProperties {
  const m = CODE_STAGE_META[stage];
  return { '--cs-color': m.color, '--cs-bg': m.bg, '--cs-border': m.border } as React.CSSProperties;
}

export function CodeStageBadge({ stage, short = false, onClick }: { stage: CodeStage; short?: boolean; onClick?: (e: React.MouseEvent) => void }) {
  const m = CODE_STAGE_META[stage];
  const label = short ? m.short : m.label;
  const title = `代码目前状态：${m.full}`;
  if (onClick) {
    return (
      <button type="button" className={`meta-pill code-stage-chip cs-${stage}`} style={CodeStageVars(stage)} title={`${title} · 点击快速切换`} onClick={onClick}>
        <CodeStageIcon stage={stage} size={11} />{label}
      </button>
    );
  }
  return (
    <span className={`meta-pill code-stage-chip cs-${stage}`} style={CodeStageVars(stage)} title={title}>
      <CodeStageIcon stage={stage} size={11} />{label}
    </span>
  );
}
