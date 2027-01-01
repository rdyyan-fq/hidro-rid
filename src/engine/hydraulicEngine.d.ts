import type { HydraulicNetwork, SimulationResult } from '../types/network';

export interface HydraulicSolverOptions {
  pressureSensors?: Record<string, number>;
  anomalyThresholdBar?: number;
}

export function computeHazenWilliamsResistance(
  lengthM: number,
  diameterMm: number,
  roughnessC: number
): number;

export function computeHazenWilliamsHeadloss(
  lengthM: number,
  diameterMm: number,
  roughnessC: number,
  flowM3s: number
): number;

export function runHydraulicSimulation(
  network: HydraulicNetwork,
  options?: HydraulicSolverOptions
): SimulationResult;
