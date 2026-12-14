export const CHARTS2_EXPECTED_DEPTHS: Readonly<Record<string,number>>;
export type Charts2DepthReceipt = {source_key:string;expected_depth:number;observed_depth:number;observed_status:string};
export type Charts2DepthQualification = "complete" | "qualified_partial" | "hold";
export function charts2SourceDepthQualification(row: Charts2DepthReceipt): Charts2DepthQualification;
export function charts2SourceSetCoverage(rows: readonly Charts2DepthReceipt[]): {
  state: Charts2DepthQualification; expectedTotal: number; observedTotal: number | null;
};
