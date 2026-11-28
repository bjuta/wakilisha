-- Preview-only: filename minted by Supabase CLI on founder Mac on 2026-11-28.
-- Do not grant YouTube browser/native access, research authority or Production release.
DO $guard$
DECLARE
 current_def text;
 original_guard text := 'if h is null or h=''api.search.brave.com'' then return null;end if;';
 new_guard text := 'if h is null or h=''api.search.brave.com'' or h=''youtube.com'' or h like ''%.youtube.com'' or h=''youtu.be'' or h like ''%.youtu.be'' or h=''youtube-nocookie.com'' or h like ''%.youtube-nocookie.com'' or h=''googlevideo.com'' or h like ''%.googlevideo.com'' or h=''ytimg.com'' or h like ''%.ytimg.com'' or h in (''youtubei.googleapis.com'',''youtube.googleapis.com'',''yt3.ggpht.com'') then return null;end if;';
BEGIN
 current_def:=pg_get_functiondef('public.mizizi_authorize_desk_access_v1(jsonb,text,text,text)'::regprocedure);
 IF current_def IS NULL OR position(original_guard in current_def)=0
 OR (length(current_def)-length(replace(current_def,original_guard,'')))<>length(original_guard)
 THEN RAISE EXCEPTION 'MIZIZI_YOUTUBE_DENY_SOURCE_DRIFT'; END IF;
 EXECUTE replace(current_def,original_guard,new_guard);
 IF position(new_guard in pg_get_functiondef('public.mizizi_authorize_desk_access_v1(jsonb,text,text,text)'::regprocedure))=0
 THEN RAISE EXCEPTION 'MIZIZI_YOUTUBE_DENY_READBACK_FAILED'; END IF;
END $guard$;
