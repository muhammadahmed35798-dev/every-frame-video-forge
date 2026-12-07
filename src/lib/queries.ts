import { queryOptions } from "@tanstack/react-query";
import { getSettings } from "./videos.functions";

export const settingsQuery = queryOptions({ queryKey: ["settings"], queryFn: () => getSettings() });
