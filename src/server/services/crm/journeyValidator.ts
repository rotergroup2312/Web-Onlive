export type JourneyStageType = 'START' | 'STEP' | 'DECISION' | 'WON' | 'LOST';

export interface JourneyGraphStageInput {
  id: string;
  stageKey: string;
  title: string;
  stageType: JourneyStageType | string;
  outcomes?: string[];
  requiredFields?: string[];
}

export interface JourneyGraphTransitionInput {
  id?: string;
  fromStageId: string;
  toStageId: string;
  label?: string;
  outcomeMatch?: string;
  conditionJson?: string;
}

export interface JourneyValidationIssue {
  code:
    | 'NO_STAGES'
    | 'MISSING_START'
    | 'MULTIPLE_STARTS'
    | 'EMPTY_TITLE'
    | 'INVALID_EDGE'
    | 'CYCLE_DETECTED'
    | 'DEAD_END_STAGE'
    | 'UNREACHABLE_STAGE'
    | 'SELF_LOOP'
    | 'MISSING_TERMINAL'
    | 'INVALID_CONDITION_JSON';
  severity: 'error' | 'warning';
  message: string;
  stageId?: string;
  transitionId?: string;
}

export interface JourneyValidationResult {
  valid: boolean;
  errors: JourneyValidationIssue[];
  warnings: JourneyValidationIssue[];
}

const TERMINAL_TYPES = new Set(['WON', 'LOST']);

export function validateJourneyGraph(
  stages: JourneyGraphStageInput[],
  transitions: JourneyGraphTransitionInput[]
): JourneyValidationResult {
  const errors: JourneyValidationIssue[] = [];
  const warnings: JourneyValidationIssue[] = [];

  if (!stages.length) {
    errors.push({
      code: 'NO_STAGES',
      severity: 'error',
      message: 'Yolda ən azı bir mərhələ olmalıdır.',
    });
    return { valid: false, errors, warnings };
  }

  const stageMap = new Map<string, JourneyGraphStageInput>();
  for (const s of stages) {
    stageMap.set(s.id, s);
    if (!s.title || !s.title.trim()) {
      errors.push({
        code: 'EMPTY_TITLE',
        severity: 'error',
        stageId: s.id,
        message: `Mərhələ adı boş ola bilməz (${s.stageKey}).`,
      });
    }
  }

  const startStages = stages.filter((s) => s.stageType === 'START');
  if (startStages.length === 0) {
    errors.push({
      code: 'MISSING_START',
      severity: 'error',
      message: 'Yolda mütləq bir başlanğıc (START) mərhələsi olmalıdır.',
    });
  } else if (startStages.length > 1) {
    errors.push({
      code: 'MULTIPLE_STARTS',
      severity: 'error',
      message: 'Yolda yalnız bir başlanğıc (START) mərhələsi ola bilər.',
    });
  }

  const hasTerminal = stages.some((s) => TERMINAL_TYPES.has(s.stageType));
  if (!hasTerminal) {
    warnings.push({
      code: 'MISSING_TERMINAL',
      severity: 'warning',
      message: 'Hesabat və çevrilmə faizi üçün ən azı bir Uğurlu (WON) və ya İtirildi (LOST) mərhələsi tövsiyə olunur.',
    });
  }

  const outgoing = new Map<string, JourneyGraphTransitionInput[]>();
  for (const s of stages) outgoing.set(s.id, []);

  for (const t of transitions) {
    if (!stageMap.has(t.fromStageId) || !stageMap.has(t.toStageId)) {
      errors.push({
        code: 'INVALID_EDGE',
        severity: 'error',
        transitionId: t.id,
        message: 'Keçid mövcud olmayan mərhələyə istinad edir.',
      });
      continue;
    }
    if (t.fromStageId === t.toStageId) {
      errors.push({
        code: 'SELF_LOOP',
        severity: 'error',
        stageId: t.fromStageId,
        transitionId: t.id,
        message: `"${stageMap.get(t.fromStageId)?.title}" mərhələsində özünə sonsuz keçid var.`,
      });
      continue;
    }
    if (t.conditionJson && t.conditionJson.trim()) {
      try {
        JSON.parse(t.conditionJson);
      } catch {
        errors.push({
          code: 'INVALID_CONDITION_JSON',
          severity: 'error',
          transitionId: t.id,
          message: `"${t.label || 'Keçid'}" şərt JSON formatı yanlışdır.`,
        });
      }
    }
    outgoing.get(t.fromStageId)!.push(t);
  }

  // 1. Cycle detection via 3-color DFS (0 = unvisited, 1 = visiting, 2 = visited)
  const color = new Map<string, number>();
  const reportedCycles = new Set<string>();
  const dfsCycle = (nodeId: string, stack: string[]) => {
    color.set(nodeId, 1);
    const edges = outgoing.get(nodeId) ?? [];
    for (const edge of edges) {
      const next = edge.toStageId;
      const nextColor = color.get(next) ?? 0;
      if (nextColor === 1) {
        const cycleKey = `${nodeId}->${next}`;
        if (!reportedCycles.has(cycleKey)) {
          reportedCycles.add(cycleKey);
          const fromTitle = stageMap.get(nodeId)?.title ?? nodeId;
          const toTitle = stageMap.get(next)?.title ?? next;
          errors.push({
            code: 'CYCLE_DETECTED',
            severity: 'error',
            stageId: next,
            transitionId: edge.id,
            message: `Sonsuz dövr aşkarlandı: "${fromTitle}" → "${toTitle}".`,
          });
        }
      } else if (nextColor === 0) {
        dfsCycle(next, [...stack, next]);
      }
    }
    color.set(nodeId, 2);
  };

  for (const s of stages) {
    if ((color.get(s.id) ?? 0) === 0) {
      dfsCycle(s.id, [s.id]);
    }
  }

  // 2. Dead-end check: non-terminal stages must have at least 1 outgoing transition
  for (const s of stages) {
    if (!TERMINAL_TYPES.has(s.stageType)) {
      const edges = outgoing.get(s.id) ?? [];
      if (edges.length === 0) {
        errors.push({
          code: 'DEAD_END_STAGE',
          severity: 'error',
          stageId: s.id,
          message: `"${s.title}" mərhələsinin çıxış keçidi (nəticəsi) yoxdur.`,
        });
      }
    }
  }

  // 3. Reachability from START
  if (startStages.length === 1) {
    const visited = new Set<string>();
    const queue = [startStages[0].id];
    visited.add(startStages[0].id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const edge of outgoing.get(curr) ?? []) {
        if (!visited.has(edge.toStageId)) {
          visited.add(edge.toStageId);
          queue.push(edge.toStageId);
        }
      }
    }
    for (const s of stages) {
      if (!visited.has(s.id)) {
        errors.push({
          code: 'UNREACHABLE_STAGE',
          severity: 'error',
          stageId: s.id,
          message: `"${s.title}" mərhələsinə başlanğıcdan çatmaq mümkün deyil.`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
