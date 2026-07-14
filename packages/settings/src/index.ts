import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';

const MAX_RECENT_WORKSPACES = 10;

export const AppUiStateSchema = z.object({
  schemaVersion: z.literal(1),
  panelSizes: z
    .object({
      left: z.number().min(0).max(100),
      center: z.number().min(0).max(100),
      right: z.number().min(0).max(100),
    })
    .optional(),
  recentWorkspaces: z.array(z.string()).max(MAX_RECENT_WORKSPACES).optional(),
  // 01_product_requirements.md §접근성 "고대비 테마 지원" / "줌과 글꼴 크기 독립 조절": persisted
  // separately from panelSizes so a user's contrast/scale choice survives across workspaces and
  // app restarts, same as panel layout does.
  accessibility: z
    .object({
      theme: z.enum(['dark', 'highContrast']),
      uiScale: z.number().min(0.75).max(2),
    })
    .optional(),
  // GOAL 12 onboarding (11_goal_implementation_plan.md GOAL 12 exit condition "신규 사용자가 문서
  // 없이 프로젝트를 열고 graph→code 탐색 가능"): the first-run welcome overlay is shown once and
  // never again after the user dismisses it (or opens any workspace) — this flag is one-way,
  // there's no in-app "show onboarding again" action.
  onboardingDismissed: z.boolean().optional(),
});

export type AppUiState = z.infer<typeof AppUiStateSchema>;

export const DEFAULT_APP_UI_STATE: AppUiState = {
  schemaVersion: 1,
  panelSizes: { left: 20, center: 55, right: 25 },
};

/**
 * File-backed store for desktop-shell UI state (currently just panel sizes). Lives in the
 * main process only — the renderer never touches the filesystem directly
 * (03_system_architecture.md §2: "Main: ... application settings").
 */
export class AppUiStateStore {
  constructor(private readonly filePath: string) {}

  load(): AppUiState {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch {
      return DEFAULT_APP_UI_STATE;
    }

    try {
      const parsed = AppUiStateSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : DEFAULT_APP_UI_STATE;
    } catch {
      return DEFAULT_APP_UI_STATE;
    }
  }

  save(state: AppUiState): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf8');
  }

  addRecentWorkspace(workspaceRoot: string): void {
    const current = this.load();
    const withoutDuplicate = (current.recentWorkspaces ?? []).filter((p) => p !== workspaceRoot);
    const recentWorkspaces = [workspaceRoot, ...withoutDuplicate].slice(0, MAX_RECENT_WORKSPACES);
    this.save({ ...current, recentWorkspaces });
  }
}
