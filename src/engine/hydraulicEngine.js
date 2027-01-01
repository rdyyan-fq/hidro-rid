/**
 * HydroTwin Pure-JS Hydraulic Solver Engine (hydraulicEngine.js)
 *
 * Implements EPANET-equivalent steady-state pressurized pipe network analysis
 * using the Global Gradient Algorithm (Todini & Pilati, 1988) with the
 * Hazen-Williams headloss formula:
 *
 *   hf = (10.67 * L * |Q|^1.852) / (C^1.852 * D^4.87)
 *
 * Supports arbitrary topologies (branched, multi-loop, multiple fixed-head
 * reservoirs/tanks, closed pipes, fixed-head and parabolic-curve pumps) in
 * pure JavaScript with zero WebAssembly dependencies.
 */

const GRAVITY_BAR_PER_M = 0.0980665; // rho * g / 1e5 for water at ~20°C
const HW_EXPONENT = 1.852;
const MIN_FLOW_M3S = 1e-7;
const MIN_DERIVATIVE = 1e-6;
const MAX_ITERATIONS = 60;
const FLOW_TOLERANCE = 1e-6; // m^3/s (0.001 L/s)
const HEAD_TOLERANCE = 1e-4; // m

function safeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Computes Hazen-Williams resistance coefficient R such that hf = R * Q * |Q|^(0.852)
 * @param {number} lengthM Pipe length in meters
 * @param {number} diameterMm Pipe internal diameter in millimeters
 * @param {number} roughnessC Hazen-Williams C coefficient
 * @returns {number} Resistance coefficient R
 */
export function computeHazenWilliamsResistance(lengthM, diameterMm, roughnessC) {
  const L = Math.max(0.1, safeNumber(lengthM, 1));
  const D = Math.max(0.005, safeNumber(diameterMm, 100) / 1000);
  const C = Math.max(10, safeNumber(roughnessC, 120));
  const denom = Math.pow(C, HW_EXPONENT) * Math.pow(D, 4.87);
  if (!Number.isFinite(denom) || denom <= 0) return 1;
  const R = (10.67 * L) / denom;
  return Number.isFinite(R) && R > 0 ? R : 1;
}

/**
 * Computes Hazen-Williams headloss (signed) in meters for flow Q (m^3/s).
 * @param {number} lengthM
 * @param {number} diameterMm
 * @param {number} roughnessC
 * @param {number} flowM3s
 * @returns {number}
 */
export function computeHazenWilliamsHeadloss(lengthM, diameterMm, roughnessC, flowM3s) {
  const q = safeNumber(flowM3s, 0);
  if (q === 0) return 0;
  const R = computeHazenWilliamsResistance(lengthM, diameterMm, roughnessC);
  const absQ = Math.abs(q);
  const hf = Math.sign(q) * R * Math.pow(absQ, HW_EXPONENT);
  return Number.isFinite(hf) ? hf : 0;
}

/**
 * Solves a dense linear system A * x = b using Gaussian elimination with partial pivoting.
 * @param {number[][]} matrix Square matrix A (n x n)
 * @param {number[]} rhs Right-hand side vector b (length n)
 * @returns {number[] | null} Solution vector x, or null if singular
 */
function solveLinearSystem(matrix, rhs) {
  const n = rhs.length;
  if (n === 0) return [];

  const A = matrix.map((row, idx) => [...row, rhs[idx]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(A[col][col]);
    for (let row = col + 1; row < n; row++) {
      const candidate = Math.abs(A[row][col]);
      if (candidate > maxAbs) {
        maxAbs = candidate;
        pivotRow = row;
      }
    }

    if (maxAbs < 1e-12) {
      // Small diagonal regularization fallback for weakly conditioned subnetworks
      A[col][col] = A[col][col] >= 0 ? 1e-9 : -1e-9;
    } else if (pivotRow !== col) {
      const temp = A[col];
      A[col] = A[pivotRow];
      A[pivotRow] = temp;
    }

    const pivot = A[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = A[row][col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k <= n; k++) {
        A[row][k] -= factor * A[col][k];
      }
    }
  }

  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = A[row][n];
    for (let col = row + 1; col < n; col++) {
      sum -= A[row][col] * x[col];
    }
    const diag = A[row][row];
    const val = Math.abs(diag) > 1e-12 ? sum / diag : 0;
    x[row] = Number.isFinite(val) ? val : 0;
  }

  return x;
}

/**
 * Evaluates headloss h(Q) and derivative dh/dQ for an active link (pipe or pump).
 * Convention: h(Q) = H_start - H_end.
 * For pumps adding head hp(Q), H_end - H_start = hp(Q) => h(Q) = -hp(Q).
 */
function evaluateLinkHydraulics(link, flowM3s) {
  if (link.type === 'pipe') {
    const R = computeHazenWilliamsResistance(link.length, link.diameter, link.roughness);
    const absQ = Math.abs(flowM3s);
    const effAbsQ = Math.max(absQ, MIN_FLOW_M3S);
    const h =
      absQ < MIN_FLOW_M3S
        ? R * Math.pow(MIN_FLOW_M3S, HW_EXPONENT - 1) * flowM3s
        : Math.sign(flowM3s) * R * Math.pow(absQ, HW_EXPONENT);
    const G = Math.max(HW_EXPONENT * R * Math.pow(effAbsQ, HW_EXPONENT - 1), MIN_DERIVATIVE);
    return { h, G };
  }

  // Pump link (ON)
  const mode = link.pumpMode || 'fixed';
  if (mode === 'curve') {
    const qDesign = Math.max(0.001, (Number(link.designFlow) || 30) / 1000); // m^3/s
    const hDesign = Math.max(1, Number(link.designHead) || 30); // m
    const hShutoff = hDesign * 1.3333;
    const b = (hShutoff - hDesign) / (qDesign * qDesign);

    if (flowM3s < 0) {
      // Implicit check valve prevents reverse flow through an active pump
      const reverseR = 1e6;
      return {
        h: -hShutoff + reverseR * flowM3s,
        G: reverseR,
      };
    }

    const hp = hShutoff - b * flowM3s * flowM3s;
    const G = Math.max(2 * b * Math.max(flowM3s, 0.0005), 1e-2);
    return { h: -hp, G };
  }

  // Fixed head addition mode with tiny hydraulic slope for matrix conditioning
  const fixedHead = Math.max(0, Number(link.fixedHead) || 25);
  const slope = 0.05; // 0.05 m per m^3/s (negligible head drop, guarantees positive G)
  if (flowM3s < 0) {
    const reverseR = 1e6;
    return {
      h: -fixedHead + reverseR * flowM3s,
      G: reverseR,
    };
  }
  return {
    h: -fixedHead + slope * flowM3s,
    G: slope,
  };
}

/**
 * Classifies pipe velocity (m/s) into SCADA visual bands.
 */
function classifyVelocity(velocityMs, isClosed) {
  if (isClosed || velocityMs < 0.001) return 'closed';
  if (velocityMs <= 1.5) return 'normal';
  if (velocityMs <= 2.5) return 'high';
  return 'critical';
}

/**
 * Computes safe tank geometry metrics (cross-sectional area, volume, remaining capacity,
 * fill percentage, and level rate of change from net inflow Q) for the 3 supported tank modes:
 * - 'circular': A = (pi * D^2) / 4, V = A * level
 * - 'uniform_area': V = Area * level
 * - 'volume': linear interpolation of Current Level between (minLevel, minVolume) and (maxLevel, maxVolume)
 *
 * @param {object} node TankNode object
 * @param {number} [netInflowLps] Signed net flow into the tank in L/s (+ filling, - draining)
 * @returns {object} TankMetrics
 */
export function computeTankGeometryMetrics(node, netInflowLps = 0) {
  const rawType = node?.geometryType;
  let geometryType = 'circular';
  if (rawType === 'circular' || rawType === 'uniform_area' || rawType === 'volume') {
    geometryType = rawType;
  } else if (node?.tankShape === 'uniform_area') {
    geometryType = 'uniform_area';
  }

  const rawMinLvl = safeNumber(node?.minLevel, 0);
  const minLevelM = Math.max(0, rawMinLvl);
  const rawMaxLvl = safeNumber(node?.maxLevel, Math.max(minLevelM + 1, 10));
  const maxLevelM = Math.max(minLevelM + 0.01, rawMaxLvl);
  const currentLevelM = Math.max(0, safeNumber(node?.initialLevel, minLevelM));
  const levelSpan = Math.max(0.01, maxLevelM - minLevelM);

  const safeDiameter = Math.max(0.1, safeNumber(node?.diameter, 12));
  const circularArea = Math.max(0.01, (Math.PI * safeDiameter * safeDiameter) / 4);

  let areaM2 = circularArea;
  let currentVolumeM3 = 0;
  let minVolumeM3 = 0;
  let maxVolumeM3 = 0;

  if (geometryType === 'uniform_area') {
    const rawArea = safeNumber(node?.area, 0);
    areaM2 = rawArea > 0 ? Math.max(0.01, rawArea) : circularArea;
    minVolumeM3 = Math.max(0, areaM2 * minLevelM);
    maxVolumeM3 = Math.max(0.01, areaM2 * maxLevelM);
    currentVolumeM3 = Math.max(0, areaM2 * currentLevelM);
  } else if (geometryType === 'volume') {
    const defaultMinVol = Math.max(0, circularArea * minLevelM);
    const defaultMaxVol = Math.max(defaultMinVol + 0.1, circularArea * maxLevelM);
    const rawMinVol = safeNumber(node?.minVolume, defaultMinVol);
    minVolumeM3 = Math.max(0, rawMinVol);
    const rawMaxVol = safeNumber(node?.maxVolume, defaultMaxVol);
    maxVolumeM3 = Math.max(minVolumeM3 + 0.01, rawMaxVol);
    const volSpan = Math.max(0.01, maxVolumeM3 - minVolumeM3);
    const t = Math.max(0, Math.min(1, (currentLevelM - minLevelM) / levelSpan));
    currentVolumeM3 = minVolumeM3 + t * volSpan;
    areaM2 = Math.max(0.01, volSpan / levelSpan);
  } else {
    // 'circular' (with legacy rectangular width*length compatibility if geometryType unset)
    if (!rawType && node?.tankShape === 'rectangular') {
      const w = safeNumber(node?.width, 0);
      const l = safeNumber(node?.length, 0);
      if (w > 0 && l > 0) {
        areaM2 = Math.max(0.01, w * l);
      }
    }
    minVolumeM3 = Math.max(0, areaM2 * minLevelM);
    maxVolumeM3 = Math.max(0.01, areaM2 * maxLevelM);
    currentVolumeM3 = Math.max(0, areaM2 * currentLevelM);
  }

  const remainingVolumeM3 = Math.max(0, maxVolumeM3 - currentVolumeM3);
  const fillPercent =
    maxVolumeM3 > 0
      ? Math.min(100, Math.max(0, (currentVolumeM3 / maxVolumeM3) * 100))
      : 0;

  // Level rate of change (m/hr): dH/dt = (Q_in [m^3/s] * 3600) / A_eff [m^2]
  const qInM3s = safeNumber(netInflowLps, 0) / 1000;
  const levelRateMPerHr = areaM2 > 0 ? (qInM3s * 3600) / areaM2 : 0;

  return {
    geometryType,
    areaM2: Number(areaM2.toFixed(2)),
    currentLevelM: Number(currentLevelM.toFixed(2)),
    minLevelM: Number(minLevelM.toFixed(2)),
    maxLevelM: Number(maxLevelM.toFixed(2)),
    currentVolumeM3: Number(currentVolumeM3.toFixed(2)),
    minVolumeM3: Number(minVolumeM3.toFixed(2)),
    maxVolumeM3: Number(maxVolumeM3.toFixed(2)),
    remainingVolumeM3: Number(remainingVolumeM3.toFixed(2)),
    fillPercent: Number(fillPercent.toFixed(1)),
    levelRateMPerHr: Number((Number.isFinite(levelRateMPerHr) ? levelRateMPerHr : 0).toFixed(3)),
  };
}

/**
 * Runs a full steady-state hydraulic simulation on the provided network.
 *
 * @param {object} network HydraulicNetwork object
 * @param {object} [options] Optional runtime parameters
 * @param {Record<string, number>} [options.pressureSensors] Map of nodeId -> actual field pressure (bar)
 * @param {number} [options.anomalyThresholdBar] Threshold (bar) for sensor vs simulation mismatch alert
 * @returns {object} SimulationResult
 */
export function runHydraulicSimulation(network, options = {}) {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const pressureSensors = options.pressureSensors || {};
  const anomalyThresholdBar =
    typeof options.anomalyThresholdBar === 'number' ? options.anomalyThresholdBar : 0.5;

  const nodes = Array.isArray(network?.nodes) ? network.nodes : [];
  const links = Array.isArray(network?.links) ? network.links : [];
  const globalMult =
    typeof network?.demandMultiplierGlobal === 'number' ? network.demandMultiplierGlobal : 1.0;

  const nodeMap = new Map();
  nodes.forEach((n) => nodeMap.set(n.id, n));

  // Identify fixed-head sources (Reservoirs and Tanks)
  const fixedHeads = new Map();
  for (const node of nodes) {
    if (node.type === 'reservoir') {
      fixedHeads.set(node.id, Number(node.head) || 0);
    } else if (node.type === 'tank') {
      const safeMinLvl = Math.max(0, safeNumber(node.minLevel, 0));
      const safeMaxLvl = Math.max(safeMinLvl + 0.01, safeNumber(node.maxLevel, 10));
      const clampedLevel = Math.min(
        safeMaxLvl,
        Math.max(safeMinLvl, safeNumber(node.initialLevel, safeMinLvl))
      );
      fixedHeads.set(node.id, safeNumber(node.elevation, 0) + clampedLevel);
    }
  }

  // Filter active links (existing endpoints and status OPEN / ON)
  const activeLinks = links.filter((link) => {
    if (!nodeMap.has(link.startNode) || !nodeMap.has(link.endNode)) return false;
    if (link.startNode === link.endNode) return false;
    if (link.type === 'pipe') return link.status !== 'CLOSED';
    if (link.type === 'pump') return link.status === 'ON';
    return false;
  });

  // BFS from all fixed-head nodes to find hydraulically connected nodes
  const adjacency = new Map();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const link of activeLinks) {
    adjacency.get(link.startNode).push(link.endNode);
    adjacency.get(link.endNode).push(link.startNode);
  }

  const connectedNodes = new Set();
  const queue = [];
  for (const fixedId of fixedHeads.keys()) {
    connectedNodes.add(fixedId);
    queue.push(fixedId);
  }
  while (queue.length > 0) {
    const curr = queue.shift();
    const neighbors = adjacency.get(curr) || [];
    for (const next of neighbors) {
      if (!connectedNodes.has(next)) {
        connectedNodes.add(next);
        queue.push(next);
      }
    }
  }

  // Unknown-head nodes (connected junctions)
  const unknownNodes = nodes.filter(
    (n) => n.type === 'junction' && connectedNodes.has(n.id)
  );
  const unknownIndex = new Map();
  unknownNodes.forEach((n, idx) => unknownIndex.set(n.id, idx));

  const solvedLinks = activeLinks.filter(
    (l) => connectedNodes.has(l.startNode) && connectedNodes.has(l.endNode)
  );

  // Initial head guess: average of fixed source heads
  let avgFixedHead = 50;
  if (fixedHeads.size > 0) {
    let sum = 0;
    for (const h of fixedHeads.values()) sum += h;
    avgFixedHead = sum / fixedHeads.size;
  }

  const currentHeads = new Map();
  for (const node of nodes) {
    if (fixedHeads.has(node.id)) {
      currentHeads.set(node.id, fixedHeads.get(node.id));
    } else {
      currentHeads.set(node.id, avgFixedHead);
    }
  }

  // Initial link flow guess: 0.01 m^3/s (10 L/s)
  const flows = new Map();
  for (const link of solvedLinks) {
    flows.set(link.id, 0.01);
  }

  // Demands in m^3/s for unknown nodes
  const demandsM3s = unknownNodes.map((n) => {
    const base = Number(n.baseDemand) || 0;
    const mult = typeof n.demandMultiplier === 'number' ? n.demandMultiplier : 1.0;
    return (base * mult * globalMult) / 1000;
  });

  // Global Gradient Algorithm (GGA) iterations
  const nu = unknownNodes.length;
  let converged = nu === 0;
  let iterations = 0;
  let maxFlowError = 0;

  if (nu > 0 && solvedLinks.length > 0) {
    for (let iter = 1; iter <= MAX_ITERATIONS; iter++) {
      iterations = iter;

      // Build A * H_new = F
      const A = Array.from({ length: nu }, () => new Array(nu).fill(0));
      const F = demandsM3s.map((d) => -d);

      const linkEvalCache = new Map();

      for (const link of solvedLinks) {
        const Q = flows.get(link.id);
        const { h, G } = evaluateLinkHydraulics(link, Q);
        const p = 1 / G;
        const y = h / G;
        linkEvalCache.set(link.id, { Q, p, y });

        const iIdx = unknownIndex.has(link.startNode) ? unknownIndex.get(link.startNode) : -1;
        const jIdx = unknownIndex.has(link.endNode) ? unknownIndex.get(link.endNode) : -1;

        const qMinusY = Q - y;

        if (iIdx >= 0) {
          A[iIdx][iIdx] += p;
          F[iIdx] -= qMinusY;
          if (jIdx >= 0) {
            A[iIdx][jIdx] -= p;
          } else {
            F[iIdx] += p * fixedHeads.get(link.endNode);
          }
        }

        if (jIdx >= 0) {
          A[jIdx][jIdx] += p;
          F[jIdx] += qMinusY;
          if (iIdx >= 0) {
            A[jIdx][iIdx] -= p;
          } else {
            F[jIdx] += p * fixedHeads.get(link.startNode);
          }
        }
      }

      const newUnknownHeads = solveLinearSystem(A, F);
      if (!newUnknownHeads) break;

      let maxHeadDiff = 0;
      for (let idx = 0; idx < nu; idx++) {
        const nodeId = unknownNodes[idx].id;
        const prevH = currentHeads.get(nodeId);
        const nextH = newUnknownHeads[idx];
        maxHeadDiff = Math.max(maxHeadDiff, Math.abs(nextH - prevH));
        currentHeads.set(nodeId, nextH);
      }

      // Update link flows
      maxFlowError = 0;
      const damping = iter > 25 ? 0.65 : 1.0;

      for (const link of solvedLinks) {
        const { Q, p, y } = linkEvalCache.get(link.id);
        const Hi = currentHeads.get(link.startNode);
        const Hj = currentHeads.get(link.endNode);
        const dQ = p * (Hi - Hj) - y;
        const nextQ = Q + damping * dQ;
        maxFlowError = Math.max(maxFlowError, Math.abs(dQ));
        flows.set(link.id, nextQ);
      }

      if (maxFlowError < FLOW_TOLERANCE && maxHeadDiff < HEAD_TOLERANCE) {
        converged = true;
        break;
      }
    }
  } else if (nu === 0 && solvedLinks.length > 0) {
    // Only fixed-head nodes connected directly by links: solve each link directly
    for (const link of solvedLinks) {
      const Hi = safeNumber(fixedHeads.get(link.startNode), 0);
      const Hj = safeNumber(fixedHeads.get(link.endNode), 0);
      if (link.type === 'pipe') {
        const R = computeHazenWilliamsResistance(link.length, link.diameter, link.roughness);
        const dh = Hi - Hj;
        if (R <= 0 || dh === 0) {
          flows.set(link.id, 0);
        } else {
          const q = Math.sign(dh) * Math.pow(Math.abs(dh) / R, 1 / HW_EXPONENT);
          flows.set(link.id, Number.isFinite(q) ? q : 0);
        }
      } else {
        flows.set(link.id, 0);
      }
    }
    converged = true;
  }

  // Compile Link Results
  const linkResults = {};
  const anomalies = [];
  let pipeCount = 0;
  let pumpCount = 0;

  // Track net outflow at fixed sources for supply reporting
  const nodeNetOutflowM3s = new Map();
  nodes.forEach((n) => nodeNetOutflowM3s.set(n.id, 0));

  for (const link of links) {
    if (link.type === 'pipe') pipeCount++;
    else pumpCount++;

    const isActive =
      connectedNodes.has(link.startNode) &&
      connectedNodes.has(link.endNode) &&
      ((link.type === 'pipe' && link.status !== 'CLOSED') ||
        (link.type === 'pump' && link.status === 'ON'));

    const flowM3s = isActive ? flows.get(link.id) || 0 : 0;
    const flowLps = Math.abs(flowM3s * 1000) < 0.0005 ? 0 : flowM3s * 1000;
    const absFlowLps = Math.abs(flowLps);

    if (isActive) {
      nodeNetOutflowM3s.set(
        link.startNode,
        (nodeNetOutflowM3s.get(link.startNode) || 0) + flowM3s
      );
      nodeNetOutflowM3s.set(
        link.endNode,
        (nodeNetOutflowM3s.get(link.endNode) || 0) - flowM3s
      );
    }

    const Hi = currentHeads.get(link.startNode) ?? 0;
    const Hj = currentHeads.get(link.endNode) ?? 0;
    const headloss = isActive ? Hi - Hj : 0;

    let velocity = 0;
    let unitHeadloss = 0;
    if (link.type === 'pipe') {
      const D = Math.max(0.005, safeNumber(link.diameter, 100) / 1000);
      const area = (Math.PI * D * D) / 4;
      velocity = isActive && area > 0 ? Math.abs(flowM3s) / area : 0;
      const L = Math.max(0.1, safeNumber(link.length, 1));
      unitHeadloss = isActive && L > 0 ? (Math.abs(headloss) / L) * 1000 : 0;
      if (!Number.isFinite(velocity)) velocity = 0;
      if (!Number.isFinite(unitHeadloss)) unitHeadloss = 0;
    }

    const direction = flowLps > 0.001 ? 1 : flowLps < -0.001 ? -1 : 0;
    const velocityZone =
      link.type === 'pipe'
        ? classifyVelocity(velocity, !isActive)
        : isActive
          ? 'normal'
          : 'closed';

    linkResults[link.id] = {
      id: link.id,
      type: link.type,
      flowLps: Number(flowLps.toFixed(3)),
      absFlowLps: Number(absFlowLps.toFixed(3)),
      velocity: Number(velocity.toFixed(3)),
      headloss: Number(headloss.toFixed(3)),
      unitHeadloss: Number(unitHeadloss.toFixed(2)),
      direction,
      status: link.status,
      velocityZone,
    };

    if (link.type === 'pipe' && isActive && velocity > 2.5) {
      anomalies.push({
        id: `vel-${link.id}`,
        targetId: link.id,
        targetKind: 'link',
        kind: 'high_velocity',
        severity: 'warning',
        message: `Kecepatan aliran tinggi di pipa ${link.id} (${velocity.toFixed(2)} m/s) — potensi rugi tekan besar.`,
        value: Number(velocity.toFixed(2)),
        unit: 'm/s',
      });
    }
  }

  // Compile Node Results & Anomalies
  const nodeResults = {};
  let totalDemandLps = 0;
  let totalSupplyLps = 0;
  let minPressureBar = null;
  let maxPressureBar = null;
  let minPressureNodeId = null;
  let maxPressureNodeId = null;

  for (const node of nodes) {
    const isConnected = connectedNodes.has(node.id);
    const elevation =
      node.type === 'reservoir' ? Number(node.head) || 0 : Number(node.elevation) || 0;

    let head = elevation;
    if (isConnected) {
      head = currentHeads.get(node.id) ?? elevation;
    }

    const pressureM = node.type === 'reservoir' ? 0 : head - elevation;
    const pressureBar = pressureM * GRAVITY_BAR_PER_M;

    let actualDemandLps = 0;
    if (node.type === 'junction') {
      const base = Number(node.baseDemand) || 0;
      const mult = typeof node.demandMultiplier === 'number' ? node.demandMultiplier : 1.0;
      actualDemandLps = isConnected ? base * mult * globalMult : 0;
      totalDemandLps += actualDemandLps;
    } else {
      // Negative demand represents inflow into network (supply)
      const netOutLps = (nodeNetOutflowM3s.get(node.id) || 0) * 1000;
      actualDemandLps = -netOutLps;
      if (netOutLps > 0) totalSupplyLps += netOutLps;
    }

    if (node.type === 'junction' && isConnected) {
      if (minPressureBar === null || pressureBar < minPressureBar) {
        minPressureBar = pressureBar;
        minPressureNodeId = node.id;
      }
      if (maxPressureBar === null || pressureBar > maxPressureBar) {
        maxPressureBar = pressureBar;
        maxPressureNodeId = node.id;
      }
    }

    // Check MQTT pressure sensor validation
    const hasSensor = typeof pressureSensors[node.id] === 'number';
    const sensorPressureBar = hasSensor ? pressureSensors[node.id] : undefined;
    const pressureDeltaBar = hasSensor
      ? Math.abs(sensorPressureBar - pressureBar)
      : undefined;

    const nodeMinPressureBar =
      node.type === 'junction'
        ? Math.max(0, safeNumber(node.minPressureBar, 0.2))
        : undefined;

    let anomalyKind = null;
    const nowTs = Date.now();

    if (!isConnected) {
      anomalyKind = 'disconnected';
      anomalies.push({
        id: `disc-${node.id}`,
        targetId: node.id,
        targetKind: 'node',
        kind: 'disconnected',
        severity: 'critical',
        message: `Node ${node.id} terisolasi dari sumber tekanan (Reservoir/Tank).`,
        value: 0,
        unit: 'bar',
        source: 'Simulasi',
        timestamp: nowTs,
      });
    } else if (node.type === 'junction') {
      const simNeg = pressureBar < 0;
      const sensorNeg = hasSensor && sensorPressureBar < 0;
      const simLow = pressureBar < nodeMinPressureBar;
      const sensorLow = hasSensor && sensorPressureBar < nodeMinPressureBar;
      const hasMismatch = hasSensor && pressureDeltaBar > anomalyThresholdBar;

      if (simNeg || sensorNeg) {
        const useMqtt = sensorNeg && (!simNeg || sensorPressureBar <= pressureBar);
        const offendingVal = useMqtt ? sensorPressureBar : pressureBar;
        const source = useMqtt ? 'MQTT' : 'Simulasi';
        anomalyKind = 'negative_pressure';
        anomalies.push({
          id: `neg-${node.id}`,
          targetId: node.id,
          targetKind: 'node',
          kind: 'negative_pressure',
          severity: 'critical',
          message: `ANOMALI / LOW PRESSURE (negatif) di ${node.id}: ${offendingVal.toFixed(2)} bar < min ${nodeMinPressureBar.toFixed(2)} bar (${source}).`,
          value: Number(offendingVal.toFixed(2)),
          unit: 'bar',
          thresholdBar: Number(nodeMinPressureBar.toFixed(2)),
          source,
          timestamp: nowTs,
        });
      } else if (simLow || sensorLow) {
        const useMqtt = sensorLow && (!simLow || sensorPressureBar <= pressureBar);
        const offendingVal = useMqtt ? sensorPressureBar : pressureBar;
        const source = useMqtt ? 'MQTT' : 'Simulasi';
        anomalyKind = 'low_pressure';
        anomalies.push({
          id: `low-${node.id}`,
          targetId: node.id,
          targetKind: 'node',
          kind: 'low_pressure',
          severity: 'warning',
          message: `ANOMALI / LOW PRESSURE di ${node.id}: ${offendingVal.toFixed(2)} bar < min ${nodeMinPressureBar.toFixed(2)} bar (${source}).`,
          value: Number(offendingVal.toFixed(2)),
          unit: 'bar',
          thresholdBar: Number(nodeMinPressureBar.toFixed(2)),
          source,
          timestamp: nowTs,
        });
      }

      if (hasMismatch) {
        if (!anomalyKind) anomalyKind = 'sensor_mismatch';
        anomalies.push({
          id: `sens-${node.id}`,
          targetId: node.id,
          targetKind: 'node',
          kind: 'sensor_mismatch',
          severity: 'critical',
          message: `Selisih sensor di ${node.id}: aktual ${sensorPressureBar.toFixed(2)} bar vs simulasi ${pressureBar.toFixed(2)} bar (Δ ${pressureDeltaBar.toFixed(2)} bar).`,
          value: Number(sensorPressureBar.toFixed(2)),
          unit: 'bar',
          thresholdBar: Number(nodeMinPressureBar.toFixed(2)),
          source: 'MQTT',
          timestamp: nowTs,
        });
      } else if (!anomalyKind && pressureBar > 4.0) {
        anomalyKind = 'high_pressure';
      }
    } else if (hasSensor && pressureDeltaBar > anomalyThresholdBar) {
      anomalyKind = 'sensor_mismatch';
      anomalies.push({
        id: `sens-${node.id}`,
        targetId: node.id,
        targetKind: 'node',
        kind: 'sensor_mismatch',
        severity: 'critical',
        message: `Anomali sensor di ${node.id}: aktual ${sensorPressureBar.toFixed(2)} bar vs simulasi ${pressureBar.toFixed(2)} bar (Δ ${pressureDeltaBar.toFixed(2)} bar).`,
        value: Number(pressureDeltaBar.toFixed(2)),
        unit: 'bar',
        source: 'MQTT',
        timestamp: nowTs,
      });
    }

    const tankMetrics =
      node.type === 'tank' ? computeTankGeometryMetrics(node, actualDemandLps) : undefined;

    nodeResults[node.id] = {
      id: node.id,
      type: node.type,
      head: Number(head.toFixed(3)),
      pressureM: Number(pressureM.toFixed(2)),
      pressureBar: Number(pressureBar.toFixed(3)),
      actualDemandLps: Number(actualDemandLps.toFixed(3)),
      connected: isConnected,
      sensorPressureBar:
        sensorPressureBar !== undefined ? Number(sensorPressureBar.toFixed(3)) : undefined,
      pressureDeltaBar:
        pressureDeltaBar !== undefined ? Number(pressureDeltaBar.toFixed(3)) : undefined,
      ...(nodeMinPressureBar !== undefined
        ? { minPressureBar: Number(nodeMinPressureBar.toFixed(2)) }
        : {}),
      anomalyKind,
      ...(tankMetrics ? { tankMetrics } : {}),
    };
  }

  // Sort anomalies: critical first
  anomalies.sort((a, b) => {
    if (a.severity === b.severity) return 0;
    return a.severity === 'critical' ? -1 : 1;
  });

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    timestamp: Date.now(),
    converged,
    iterations,
    maxFlowError: Number(maxFlowError.toExponential(2)),
    solveTimeMs: Number(Math.max(0.1, endTime - startTime).toFixed(2)),
    nodes: nodeResults,
    links: linkResults,
    summary: {
      nodeCount: nodes.length,
      pipeCount,
      pumpCount,
      totalDemandLps: Number(totalDemandLps.toFixed(2)),
      totalSupplyLps: Number(totalSupplyLps.toFixed(2)),
      minPressureBar: minPressureBar !== null ? Number(minPressureBar.toFixed(2)) : null,
      maxPressureBar: maxPressureBar !== null ? Number(maxPressureBar.toFixed(2)) : null,
      minPressureNodeId,
      maxPressureNodeId,
    },
    anomalies,
  };
}
