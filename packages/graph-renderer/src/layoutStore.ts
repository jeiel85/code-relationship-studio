import * as fs from 'node:fs';
import * as path from 'node:path';

export type GraphLayoutPositions = Record<string, { x: number; y: number }>;

/**
 * Persists force-simulation node positions per workspace so re-opening a project (or an
 * incremental re-index in GOAL 7) doesn't reshuffle the whole graph
 * (04_graph_domain_model.md §9: "pin된 노드와 사용자의 탐색 context 유지").
 * Main-process only, same pattern as graph-query's ProjectionCacheStore.
 */
export class GraphLayoutStore {
  constructor(private readonly layoutDir: string) {}

  private filePath(workspaceId: string): string {
    return path.join(this.layoutDir, `${workspaceId}.layout.json`);
  }

  load(workspaceId: string): GraphLayoutPositions {
    try {
      const raw = fs.readFileSync(this.filePath(workspaceId), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return {};
      return parsed as GraphLayoutPositions;
    } catch {
      return {};
    }
  }

  save(workspaceId: string, positions: GraphLayoutPositions): void {
    fs.mkdirSync(this.layoutDir, { recursive: true });
    fs.writeFileSync(this.filePath(workspaceId), JSON.stringify(positions), 'utf8');
  }
}
