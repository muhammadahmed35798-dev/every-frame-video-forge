import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { getSettings, saveSettings } from "@/lib/videos.functions";
import { ABSOLUTE_MAX_UPLOAD_GB } from "@/lib/clip-selection";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const settingsQuery = queryOptions({ queryKey: ["settings"], queryFn: () => getSettings() });

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: "Settings — ClipMind AI" }, { name: "description", content: "Upload and clip preferences." }, { property: "og:title", content: "Settings — ClipMind AI" }, { property: "og:description", content: "Upload and clip preferences." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(settingsQuery),
  component: SettingsPage,
});

function SettingsPage() {
  const { data } = useSuspenseQuery(settingsQuery);
  const [form, setForm] = useState(data);
  const qc = useQueryClient();
  const save = useServerFn(saveSettings);
  const m = useMutation({
    mutationFn: () => save({ data: form }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["settings"] }); toast.success("Settings saved"); },
    onError: (e) => toast.error(e.message),
  });
  const field = (key: keyof typeof form, label: string, hint: string, step = 1) => (
    <div className="grid gap-2">
      <Label htmlFor={key}>{label}</Label>
      <Input id={key} type="number" step={step} value={form[key]} onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })} />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
  return (
    <div className="mx-auto grid max-w-xl gap-6">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <form className="grid gap-6 rounded-2xl border border-border bg-card p-6" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        {field("maxUploadGb", "Upload size limit (GB)", `Videos of any length are accepted; only file size is limited. Storage capacity allows up to ${ABSOLUTE_MAX_UPLOAD_GB} GB per file.`, 0.1)}
        {field("defaultClipCount", "Default number of clips", "Pre-selected on the upload page.")}
        {field("minClipSeconds", "Shortest clip (seconds)", "AI won't pick moments shorter than this.")}
        {field("maxClipSeconds", "Longest clip (seconds)", "AI won't pick moments longer than this.")}
        <Button type="submit" disabled={m.isPending} className="bg-brand text-primary-foreground">Save settings</Button>
      </form>
    </div>
  );
}
