export const YOUTUBE_EXPORT_ENDPOINT: string;
export const YOUTUBE_EXPORT_MODE: "official_export_upload";
export const YOUTUBE_EXPORT_PERIOD_AUTHORITY: "operator_confirmed_official_export";
export const YOUTUBE_EXPORT_PARSER_VERSION: "charts2-youtube-official-export-v1";
export const YOUTUBE_EXPORT_ACK: string;
export function youtubeExportWeekEnd(period:string, observedAt:string):string;
export function parseYouTubeKenyaOfficialExport(
  raw:string, period:string,
  options:{endpoint:string;observed_at:string;acknowledgement:string}
): {
  source_key:string;market:string;chart_depth:number;observed_depth:number;
  behavior:string;metric:string;status:string;native_period:string;
  native_period_authority:string;provider_week_ending_date:string;
  source_period_key:string;candidate_only:boolean;eligible_for_scoring:boolean;
  rows:Array<{rank:number;provider_track_id:string;title:string;artist:string;view_count:number;provider_url:string}>;
};
