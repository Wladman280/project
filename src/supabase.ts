import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://omkwugadkrgeojxppcwl.supabase.co";

export const SUPABASE_KEY = "sb_publishable_GW4HzjgvIdtI_r1LZKk1cw_b7AoHL15";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_KEY
);
