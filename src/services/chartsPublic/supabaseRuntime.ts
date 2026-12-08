/** Compatibility names; all public Charts reads use the governed gateway. */
import { getV2ChartFamilies, getV2ChartFamily, getV2ChartEditionsForFamily,
  getV2LatestChartEdition, getV2ChartEdition, getV2ChartEditionEntries, getV2TrackChartHistory } from "./v2Adapter";
export async function getSupabaseChartFamilies() { return (await getV2ChartFamilies()).families; }
export const getSupabaseChartFamily = getV2ChartFamily;
export const getSupabaseChartEditionsForFamily = getV2ChartEditionsForFamily;
export const getSupabaseLatestChartEdition = getV2LatestChartEdition;
export const getSupabaseChartEdition = getV2ChartEdition;
export const getSupabaseChartEditionEntries = getV2ChartEditionEntries;
export const getSupabaseTrackChartHistory = getV2TrackChartHistory;
