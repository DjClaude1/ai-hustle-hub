import { useState, useRef, useEffect, useCallback } from "react";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.mjs?url";
import { useParams, Link, useNavigate } from "react-router-dom";
import { getToolById } from "@/data/tools";
import type { ToolInput } from "@/data/tools";
import { resumeTemplates, getTemplateById } from "@/data/resumeTemplates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ArrowLeft, Copy, Download, Loader2, Sparkles, Check,
  Upload, Save, History, Clock, Trash2, AlertTriangle,
  Crown, FileText, Lock, Pencil, Eye, Wand2, RefreshCw, Maximize2, Minimize2,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription } from "@/hooks/useSubscription";
import { supabase } from "@/integrations/supabase/client";
import { SharePanel } from "@/components/SharePanel";
import { ProductPreview } from "@/components/ProductPreview";
import { UpgradeModal } from "@/components/UpgradeModal";
import { DownloadMenu } from "@/components/DownloadMenu";
import type { PlanTier } from "@/lib/plans";
import { getNextWorkflowStep } from "@/lib/workflows";
import { buildManualGenerationBrief, extractBasicCvData, isAiCreditsError } from "@/lib/aiFallbacks";
import { JobAutoApply } from "@/components/JobAutoApply";
import { BusinessExecute } from "@/components/BusinessExecute";
import { ollamaChatStream, ollamaChatText, parseOllamaJson } from "@/lib/ollama";

const runOcr = async (source: HTMLCanvasElement | File): Promise<string> => {
  const tesseract: any = await import("tesseract.js");
  const worker = await tesseract.createWorker("eng");
  try {
    const result = await worker.recognize(source);
    return String(result.data?.text || "").trim();
  } finally {
    await worker.terminate();
  }
};
const extractPdfText = async (file: File): Promise<string> => {
  const pdfjs: any = await import("pdfjs-dist/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let fullText = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const textItems = content.items.filter((it: any) => "str" in it && String(it.str).trim());
    // Preserve PDF line breaks so section headings remain detectable.
    const rows: { y: number; items: { x: number; text: string }[] }[] = [];
    for (const item of textItems) {
      const y = Number(item.transform?.[5] ?? 0);
      const x = Number(item.transform?.[4] ?? 0);
      let row = rows.find((candidate) => Math.abs(candidate.y - y) <= 3.5);
      if (!row) { row = { y, items: [] }; rows.push(row); }
      row.items.push({ x, text: String(item.str).trim() });
    }
    const pageLines = rows
      .sort((a, b) => b.y - a.y)
      .map((row) => row.items.sort((a, b) => a.x - b.x).map((item) => item.text).join(" ").replace(/\s+/g, " ").trim())
      .filter(Boolean);
    let pageText = pageLines.join("\n").trim();
    if (pageText.length < 25) {
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext("2d");
      if (context) {
        await page.render({ canvasContext: context, viewport }).promise;
        pageText = await runOcr(canvas);
      }
    }
    fullText += pageText + "\n\n";
  }
  return fullText.trim();
};
const extractImageText = async (file: File): Promise<string> => runOcr(file);
const extractDocxText = async (file: File): Promise<string> => {
  const mammoth: any = await import("mammoth");
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return String(result.value || "").trim();
};
const extractRtfText = (raw: string): string => raw
  .replace(/\\\x27[0-9a-f]{2}/gi, " ")
  .replace(/\\u-?\d+\??/g, " ")
  .replace(/\\[a-z]+-?\d* ?/gi, " ")
  .replace(/[{}]/g, " ").replace(/\s+/g, " ").trim();
const extractHtmlText = (raw: string): string => {
  const doc = new DOMParser().parseFromString(raw, "text/html");
  doc.querySelectorAll("script,style,noscript").forEach((node) => node.remove());
  return (doc.body?.innerText || doc.body?.textContent || "").trim();
};
const extractOdtText = async (file: File): Promise<string> => {
  const zip: any = await import("fflate");
  const archive = zip.unzipSync(new Uint8Array(await file.arrayBuffer()));
  const content = archive["content.xml"];
  if (!content) throw new Error("No readable ODT content found");
  const xml = new DOMParser().parseFromString(new TextDecoder().decode(content), "application/xml");
  return Array.from(xml.getElementsByTagName("text:p")).map((node) => node.textContent || "").join("\n").trim();
};
const extractLegacyDocText = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decoded = [new TextDecoder("windows-1252").decode(bytes), new TextDecoder("utf-16le").decode(bytes)];
  return decoded.map((raw) => (raw.match(/[A-Za-z0-9][A-Za-z0-9 .,;:\x27"()\-+/@#&%!?]{3,}/g) || []).join(" ").replace(/\s+/g, " ").trim()).sort((a, b) => b.length - a.length)[0] || "";
};
const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate`;
type GenerationFallback = { title: string; prompt: string };

const ToolInputField = ({ input, value, onChange }: { input: ToolInput; value: string; onChange: (val: string) => void }) => {
  const base = "w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all";
  if (input.type === "select") return <div><label className="mb-1.5 block text-sm font-medium text-foreground">{input.label}{input.required && <span className="ml-1 text-destructive">*</span>}</label><select value={value} onChange={(e) => onChange(e.target.value)} className={base}><option value="">{input.placeholder}</option>{input.options?.map((opt) => <option key={opt} value={opt}>{opt}</option>)}</select></div>;
  if (input.type === "textarea") return <div><label className="mb-1.5 block text-sm font-medium text-foreground">{input.label}{input.required && <span className="ml-1 text-destructive">*</span>}</label><textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={input.placeholder} rows={3} className={`${base} resize-none`} /></div>;
  return <div><label className="mb-1.5 block text-sm font-medium text-foreground">{input.label}{input.required && <span className="ml-1 text-destructive">*</span>}</label><Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={input.placeholder} /></div>;
};

const UsageBanner = ({ remaining, isPremium, tier }: { remaining: number | null; isPremium: boolean; tier: string }) => {
  if (isPremium || remaining === null || remaining > 2) return null;
  const limitText = tier === "free" ? "20/day" : tier === "creator" ? "200/month" : "600/month";
  return <div className={`mb-4 flex items-center gap-3 rounded-lg border p-3 text-sm ${remaining === 0 ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-accent/30 bg-accent/5 text-accent-foreground"}`}>{remaining === 0 ? <><AlertTriangle className="h-4 w-4 shrink-0" /><span>Daily free limit reached ({limitText}). Your allowance resets tomorrow.</span></> : <><Clock className="h-4 w-4 shrink-0" /><span>{remaining} free generation{remaining !== 1 ? "s" : ""} remaining today.</span></>}</div>;
};

const TemplateSelector = ({ selected, onSelect, isPro }: { selected: string; onSelect: (id: string) => void; isPro: boolean }) => <div className="rounded-xl border border-border bg-card p-6 shadow-soft mb-4"><h3 className="font-display text-sm font-semibold text-foreground mb-3">Choose Resume Template</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{resumeTemplates.map((tmpl) => { const locked = false; const isSelected = selected === tmpl.id; return <button key={tmpl.id} onClick={() => !locked && onSelect(tmpl.id)} disabled={locked} className={`relative text-left rounded-lg border p-3 transition-all ${isSelected ? "border-primary bg-primary/5 ring-2 ring-primary/20" : locked ? "border-border bg-muted/30 opacity-60 cursor-not-allowed" : "border-border hover:border-primary/30 hover:bg-secondary/50"}`}><div className="flex items-center justify-between"><span className="text-sm font-medium text-foreground">{tmpl.name}</span>{locked && <span className="flex items-center gap-1 text-xs text-accent"><Lock className="h-3 w-3" /> Pro</span>}{isSelected && <Check className="h-4 w-4 text-primary" />}</div><p className="text-xs text-muted-foreground mt-1">{tmpl.description}</p></button>; })}</div><p className="mt-3 text-xs text-muted-foreground">All 10 resume templates are included with free access.</p></div>;

const CvUploadSection = ({ onParsed, loading }: { onParsed: (data: Record<string, string>) => void; loading: boolean }) => {
  const [parsing, setParsing] = useState(false); const [showPaste, setShowPaste] = useState(false); const [pasteText, setPasteText] = useState(""); const [importedText, setImportedText] = useState(""); const [importedName, setImportedName] = useState(""); const fileRef = useRef<HTMLInputElement>(null);
  const parseCvText = async (cvText: string, fileName = "Pasted CV text") => { if (cvText.trim().length < 20) { toast.error("Text is too short. Please provide more CV content."); return; } setParsing(true); try { let parsedData: Record<string, string> | null = null; let parseError: any = null;
      try {
        parsedData = parseOllamaJson<Record<string, string>>(await ollamaChatText({
          system: "You are an expert CV parser. Return only a JSON object with fullName, email, phone, location, linkedIn, portfolio, role, experience, skills, education and summary. Use empty strings for missing fields. Never invent facts.",
          user: "Extract the fields from this CV text. Preserve company names, dates and responsibilities in experience.\n\n" + cvText.slice(0, 8000),
          jsonMode: true,
          temperature: 0.1,
          maxTokens: 2200,
        }));
      } catch (localError) {
        console.warn("Local Ollama CV parsing unavailable; using hosted parser.", localError);
        const serverResult = await supabase.functions.invoke("parse-cv", { body: { cvText } });
        parsedData = serverResult.data;
        parseError = serverResult.error;
      } if (!parseError && parsedData && !parsedData.error) { const localData = extractBasicCvData(cvText); const mergedData: Record<string, string> = {}; for (const key of Object.keys(localData)) { const serverValue = typeof parsedData[key] === "string" ? parsedData[key].trim() : ""; const localValue = typeof localData[key as keyof typeof localData] === "string" ? localData[key as keyof typeof localData].trim() : ""; mergedData[key] = serverValue || localValue; } const extractedCount = Object.values(mergedData).filter((value) => value.trim()).length; setImportedText(cvText); setImportedName(fileName); onParsed(mergedData); if (extractedCount) toast.success(`CV details extracted — ${extractedCount} fields found and empty fields filled. Review below.`); else toast.warning("CV text was read, but no recognizable details were found. Try a text-based PDF/DOCX or paste the CV text."); setShowPaste(false); setPasteText(""); return; } const parseStatus = (parseError as any)?.context?.status; const fallbackData = extractBasicCvData(cvText); if (Object.values(fallbackData).some(Boolean)) { setImportedText(cvText); setImportedName(fileName); onParsed(fallbackData); toast.success(parseStatus === 402 ? "AI parsing is paused — we extracted what we could locally. Review below." : "AI parsing was unavailable; we extracted basic details locally. Review and complete them below."); setShowPaste(false); setPasteText(""); } else toast.error(parsedData?.error || parseError?.message || "Could not extract details. Please fill in the fields manually."); } catch (e) { console.error("CV parse error:", e); const fallbackData = extractBasicCvData(cvText); if (Object.values(fallbackData).some(Boolean)) { setImportedText(cvText); setImportedName(fileName); onParsed(fallbackData); toast.success("Extracted basic details locally. Review and edit below."); setShowPaste(false); setPasteText(""); } else toast.error("Failed to parse CV. Please fill in the fields manually."); } finally { setParsing(false); } };
  const handleFile = async (file: File) => {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    setParsing(true);
    try {
      let cvText = "";
      if (["jpg", "jpeg", "png", "webp", "bmp", "tif", "tiff"].includes(ext || "")) {
        toast.message("Reading CV image with OCR…" );
        cvText = await extractImageText(file);
      } else if (ext === "pdf") {
        toast.message("Reading PDF…");
        cvText = await extractPdfText(file);
      } else if (ext === "docx") {
        toast.message("Extracting Word document…");
        cvText = await extractDocxText(file);
      } else if (ext === "doc") {
        toast.message("Reading legacy Word document…");
        cvText = await extractLegacyDocText(file);
      } else if (ext === "odt") {
        toast.message("Extracting OpenDocument…");
        cvText = await extractOdtText(file);
      } else if (ext === "rtf") {
        cvText = extractRtfText(await file.text());
      } else if (ext === "html" || ext === "htm") {
        cvText = extractHtmlText(await file.text());
      } else if (ext === "txt" || ext === "md") {
        cvText = await file.text();
      } else {
        toast.error("Unsupported format. Use PDF, DOC, DOCX, ODT, RTF, HTML, TXT, Markdown or an image (JPG, PNG, WEBP, TIFF).");
        setShowPaste(true);
        return;
      }
      if (cvText.trim().length < 30) {
        toast.error(ext === "doc" ? "This legacy DOC file could not be read reliably. Save it as DOCX or PDF and upload again." : "No readable CV text found. Try DOCX or PDF, or paste the CV text.");
        setShowPaste(true);
        return;
      }
      await parseCvText(cvText, file.name);
    } catch (e) {
      console.error("File read error:", e);
      toast.error("Could not extract text. Try saving the file as DOCX or PDF, or paste the CV text.");
      setShowPaste(true);
    } finally { setParsing(false); }
  };
  return <div className="rounded-xl border border-dashed border-primary/30 bg-primary/5 p-4 space-y-3"><div className="flex items-center gap-3"><Upload className="h-5 w-5 text-primary shrink-0" /><div className="flex-1"><p className="text-sm font-medium text-foreground">Import your existing CV</p><p className="text-xs text-muted-foreground">Upload PDF, Word, ODT, RTF, HTML, TXT, Markdown or CV image (JPG/PNG/WEBP/TIFF)</p></div><div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => setShowPaste(!showPaste)} disabled={parsing || loading}><FileText className="h-3.5 w-3.5" />{showPaste ? "Hide" : "Paste Text"}</Button><Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={parsing || loading}>{parsing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}{parsing ? "Reading..." : "Upload File"}</Button></div></div>{showPaste && <div className="space-y-2 animate-fade-up"><textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder="Paste your full CV / resume text here…" rows={6} className="w-full rounded-lg border border-border bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all resize-none" /><Button variant="hero" size="sm" onClick={() => parseCvText(pasteText)} disabled={parsing || pasteText.trim().length < 20} className="w-full">{parsing ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Parsing CV...</> : <><Sparkles className="h-3.5 w-3.5" /> Parse &amp; Auto-Fill</>}</Button></div>}<input ref={fileRef} type="file" className="hidden" accept=".pdf,.doc,.docx,.odt,.rtf,.html,.htm,.txt,.md,.jpg,.jpeg,.png,.webp,.bmp,.tif,.tiff,image/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); if (fileRef.current) fileRef.current.value = ""; }} />{importedText && <div className="rounded-lg border border-border bg-background p-3"><p className="mb-2 text-sm font-medium text-foreground">Imported CV: {importedName}</p><p className="mb-2 text-xs text-muted-foreground">Text extracted from your upload (scroll to review). Your parsed details are filled into the fields below.</p><pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-3 text-xs leading-relaxed text-foreground">{importedText}</pre></div>}</div>;
};

const HistoryPanel = ({ toolId, onLoad }: { toolId: string; onLoad: (output: string, inputs: Record<string, string>) => void }) => {
  const [history, setHistory] = useState<any[]>([]); const [open, setOpen] = useState(false); const { user } = useAuth();
  const loadHistory = useCallback(async () => { if (!user) return; const { data } = await supabase.from("generations").select("*").eq("tool_id", toolId).eq("user_id", user.id).order("created_at", { ascending: false }).limit(20); setHistory(data || []); }, [user, toolId]);
  useEffect(() => { if (open) loadHistory(); }, [open, loadHistory]); if (!user) return null;
  return <><Button variant="outline" size="sm" onClick={() => setOpen(!open)} className="gap-1.5"><History className="h-3.5 w-3.5" /> History</Button>{open && <div className="mt-3 rounded-xl border border-border bg-card p-4 shadow-soft animate-fade-up"><h4 className="text-sm font-semibold text-foreground mb-3">Recent Generations</h4>{history.length === 0 ? <p className="text-xs text-muted-foreground">No history yet.</p> : <div className="space-y-2 max-h-64 overflow-y-auto">{history.map((item) => <button key={item.id} onClick={() => { onLoad(item.output, item.inputs as Record<string, string>); setOpen(false); toast.success("Loaded from history"); }} className="w-full text-left rounded-lg border border-border p-3 hover:bg-secondary/50 transition-colors"><p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleDateString()} · {new Date(item.created_at).toLocaleTimeString()}</p><p className="text-sm text-foreground truncate mt-0.5">{item.output.slice(0, 100)}...</p></button>)}</div>}</div>}</>;
};

const ToolPage = () => {
  const { toolId } = useParams<{ toolId: string }>(); const tool = getToolById(toolId || ""); const { user, session } = useAuth(); const { tier, isPro, isAdmin, canAccessTool, getRequiredPlan: getReqPlan, trialActive, refresh: refreshSub } = useSubscription(); const navigate = useNavigate();
  const [inputValues, setInputValues] = useState<Record<string, string>>({}); const [selectedTemplate, setSelectedTemplate] = useState("classic-professional"); const [outputTone, setOutputTone] = useState("Professional"); const [outputLength, setOutputLength] = useState("Detailed"); const [targetAudience, setTargetAudience] = useState("General audience"); const [output, setOutput] = useState(""); const [loading, setLoading] = useState(false); const [copied, setCopied] = useState(false); const [remaining, setRemaining] = useState<number | null>(null); const [draftSaving, setDraftSaving] = useState(false); const [generationFallback, setGenerationFallback] = useState<GenerationFallback | null>(null); const [editingOutput, setEditingOutput] = useState(false); const [upgradeOpen, setUpgradeOpen] = useState(false); const [upgradeRequired, setUpgradeRequired] = useState<PlanTier>("creator"); const abortRef = useRef<AbortController | null>(null); const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null); const previewRef = useRef<HTMLDivElement>(null); const cvImportedRef = useRef(false);

  useEffect(() => { if (!user || !toolId) return; const loadDraft = async () => { const { data } = await supabase.from("drafts").select("inputs").eq("tool_id", toolId).eq("user_id", user.id).maybeSingle(); const savedInputs = (data?.inputs as Record<string, string> | null) || {}; let nextInputs = savedInputs; try { const raw = window.sessionStorage.getItem("ai-hustle-workflow-context"); if (raw) { const context = JSON.parse(raw) as { sourceToolId?: string; output?: string }; if (context.output && context.sourceToolId) { const targetTextarea = tool?.inputs.find((input) => input.type === "textarea")?.key; if (targetTextarea && !nextInputs[targetTextarea]?.trim()) nextInputs = { ...nextInputs, [targetTextarea]: `Previous workflow output from ${context.sourceToolId}:\n\n${context.output.slice(0, 12000)}` }; window.sessionStorage.removeItem("ai-hustle-workflow-context"); } } } catch (error) { console.warn("Could not restore workflow context", error); } if (Object.keys(nextInputs).length && !cvImportedRef.current) setInputValues(nextInputs); if (nextInputs._template) setSelectedTemplate(nextInputs._template); }; loadDraft(); }, [user, toolId, tool]);
  useEffect(() => { if (!user) return; const loadProfile = async () => { const { data } = await supabase.from("profiles").select("generations_today, last_generation_date, is_premium, subscription_tier").eq("id", user.id).single(); if (data) { const isFree = data.subscription_tier === "free" && !data.is_premium; if (!isFree) { setRemaining(null); return; } const limit = 20; const today = new Date().toISOString().split("T")[0]; if (data.last_generation_date === today) setRemaining(Math.max(0, limit - data.generations_today)); else setRemaining(limit); } }; loadProfile(); }, [user]);
  const saveDraft = useCallback(async (values: Record<string, string>) => { if (!user || !toolId) return; setDraftSaving(true); await supabase.from("drafts").upsert({ user_id: user.id, tool_id: toolId, inputs: values, updated_at: new Date().toISOString() }, { onConflict: "user_id,tool_id" }); setDraftSaving(false); }, [user, toolId]);
  const setField = (key: string, val: string) => { const next = { ...inputValues, [key]: val }; setInputValues(next); if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current); autoSaveTimer.current = setTimeout(() => saveDraft(next), 2000); };
  const isResumeBuilder = toolId === "resume-builder" || toolId === "cover-letter";
  const isEbookChapterLocked = (_val: string) => false;
  if (!tool) return <div className="flex min-h-screen items-center justify-center pt-14"><div className="text-center"><h1 className="font-display text-2xl font-bold text-foreground">Tool not found</h1><Link to="/dashboard" className="mt-4 inline-block text-primary hover:underline">← Back to Dashboard</Link></div></div>;
  const toolLocked = !canAccessTool(tool.id); const requiredPlan: PlanTier = getReqPlan(tool.id);
  const buildUserInput = () => { const lines: string[] = []; if (isResumeBuilder && selectedTemplate) { const tmpl = getTemplateById(selectedTemplate); if (tmpl) lines.push(`[Template Style: ${tmpl.name}]`, tmpl.promptAddon, ""); } if (isResumeBuilder) { const personalFields = [["fullName", "Full Name"], ["contactEmail", "Email"], ["phone", "Phone"], ["location", "Location"], ["linkedIn", "LinkedIn"], ["portfolio", "Portfolio/Website"]]; const personalLines = personalFields.map(([key, label]) => inputValues[key]?.trim() ? `${label}: ${inputValues[key].trim()}` : null).filter(Boolean); if (personalLines.length) lines.push("=== Personal Details ===", ...(personalLines as string[]), ""); } lines.push("=== Output Quality Controls ===", `Tone: ${outputTone}`, `Depth: ${outputLength}`, `Target audience: ${targetAudience}`, "Make the result specific, practical, polished, and ready to use. Avoid generic filler.", ""); tool.inputs.forEach((inp) => { const val = inputValues[inp.key]?.trim(); if (val) lines.push(`${inp.label}: ${val}`); }); return lines.join("\n"); };

  const handleGenerate = async () => {
    if (!user) { toast.error("Please sign in to generate content"); navigate("/auth"); return; }
    if (toolLocked) { setUpgradeOpen(true); toast.message("This high-compute feature will be available as an optional upgrade later."); return; }
    const chapterVal = inputValues["chapters"] || ""; if (isEbookChapterLocked(chapterVal)) { toast.error("Chapters above 15 require a Pro plan. Upgrade to unlock more chapters."); return; }
    const missing = tool.inputs.filter((i) => i.required && !inputValues[i.key]?.trim()); if (missing.length) { toast.error(`Please fill in: ${missing.map((m) => m.label).join(", ")}`); return; }
    abortRef.current?.abort(); const controller = new AbortController(); abortRef.current = controller; setLoading(true); setOutput(""); setGenerationFallback(null);
    try {
      const userInput = buildUserInput();
      const requestBody = { toolId: tool.id, toolName: tool.name, toolPrompt: tool.prompt, userInput };
      let resp: Response | null = null;
      let usedOllama = false;
      if (isAdmin) {
        try {
          resp = await ollamaChatStream({
            system: "You are an expert AI assistant powering " + tool.name + " inside AI Hustle Hub. Task: " + tool.prompt + "\n\nReturn complete, polished, production-ready content. Be specific, actionable, tailored to the supplied inputs, and avoid placeholders or generic filler.",
            user: userInput,
            signal: controller.signal,
            temperature: 0.25,
            maxTokens: 8192,
          });
          usedOllama = true;
        } catch (localError) {
          if (controller.signal.aborted) throw localError;
          console.warn("Local Ollama unavailable; falling back to the hosted AI function.", localError);
        }
      }
      if (!resp) {
        resp = await fetch(CHAT_URL, { method: "POST", headers: { "Content-Type": "application/json", apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + (session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) }, body: JSON.stringify(requestBody), signal: controller.signal });
      }
      if (!resp.ok) { const err = await resp.json().catch(() => ({ error: "Generation failed" })); if (err.code === "UPGRADE_REQUIRED") { setUpgradeRequired((err.required as PlanTier) || requiredPlan); setUpgradeOpen(true); toast.error(err.trial_available ? "Start your free premium trial to use this tool." : (err.error || "Upgrade required")); } else if (err.code === "TRIAL_EXHAUSTED") { setUpgradeRequired((err.required as PlanTier) || requiredPlan); setUpgradeOpen(true); toast.error("Free trial exhausted — subscribe to keep going."); } else if (err.code === "DAILY_LIMIT" || err.code === "MONTHLY_LIMIT" || err.code === "LIMIT_REACHED") { setRemaining(0); toast.error(err.error || "Daily free limit reached. Your allowance resets tomorrow."); } else if (resp.status === 429) toast.error(err.error || "Too many requests right now. Please wait a moment and try again."); else if (resp.status === 402) { setGenerationFallback({ title: tool.name, prompt: buildManualGenerationBrief({ toolName: tool.name, toolPrompt: tool.prompt, userInput }) }); toast.error("AI is paused right now, so we prepared a full generation brief you can copy or download below."); } else toast.error(err.error || "Something went wrong"); setLoading(false); return; }
      if (!resp.body) { toast.error("No response stream"); setLoading(false); return; }
      const reader = resp.body.getReader(); const decoder = new TextDecoder(); let buffer = ""; let accumulated = "";
      while (true) { const { done, value } = await reader.read(); if (done) break; buffer += decoder.decode(value, { stream: true }); let newlineIndex: number; while ((newlineIndex = buffer.indexOf("\n")) !== -1) { let line = buffer.slice(0, newlineIndex); buffer = buffer.slice(newlineIndex + 1); if (line.endsWith("\r")) line = line.slice(0, -1); if (line.startsWith(":") || line.trim() === "") continue; if (!line.startsWith("data: ")) continue; const jsonStr = line.slice(6).trim(); if (jsonStr === "[DONE]") break; try { const parsed = JSON.parse(jsonStr); const content = parsed.choices?.[0]?.delta?.content; if (content) { accumulated += content; setOutput(accumulated); } } catch { buffer = line + "\n" + buffer; break; } } }
      if (buffer.trim()) for (let raw of buffer.split("\n")) { if (!raw) continue; if (raw.endsWith("\r")) raw = raw.slice(0, -1); if (raw.startsWith(":") || raw.trim() === "" || !raw.startsWith("data: ")) continue; const jsonStr = raw.slice(6).trim(); if (jsonStr === "[DONE]") continue; try { const parsed = JSON.parse(jsonStr); const content = parsed.choices?.[0]?.delta?.content; if (content) { accumulated += content; setOutput(accumulated); } } catch { /* Ignore malformed or partial SSE chunks and continue reading. */ } }
      if (!isAdmin && remaining !== null) setRemaining(Math.max(0, remaining - 1)); void refreshSub();
      if (user && accumulated) supabase.from("generations").insert({ user_id: user.id, tool_id: tool.id, tool_name: tool.name, inputs: { ...inputValues, _template: selectedTemplate }, output: accumulated }).then(({ error }) => { if (error) console.error("Save generation error:", error); });
      toast.success(usedOllama ? "Generated locally with Ollama!" : "Generated successfully!");
    } catch (e: any) { if (e.name !== "AbortError") { console.error("Generation error:", e); toast.error("Generation failed — please try again."); } } finally { setLoading(false); }
  };
  const handleCopy = () => { navigator.clipboard.writeText(output); setCopied(true); toast.success("Copied to clipboard"); setTimeout(() => setCopied(false), 2000); };
  const handleContinueWorkflow = () => { const next = getNextWorkflowStep(tool.id); if (!next || !output) return; const nextTool = getToolById(next.toolId); if (!nextTool) return; if (!canAccessTool(next.toolId)) { setUpgradeRequired(getReqPlan(next.toolId)); setUpgradeOpen(true); return; } try { window.sessionStorage.setItem("ai-hustle-workflow-context", JSON.stringify({ sourceToolId: tool.id, output })); } catch (error) { console.warn("Could not persist workflow context", error); } navigate(`/tools/${next.toolId}`); };
  const downloadTextContent = (content: string, filename: string) => { const blob = new Blob([content], { type: "text/plain" }); const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url); };
  const handleCopyGenerationBrief = () => { if (generationFallback) { navigator.clipboard.writeText(generationFallback.prompt); toast.success("Brief copied to clipboard"); } };
  const handleDownloadGenerationBrief = () => { if (generationFallback) { downloadTextContent(generationFallback.prompt, `${tool.id}-brief.txt`); toast.success("Brief downloaded!"); } };
  const handleCvParsed = (data: Record<string, string>) => { cvImportedRef.current = true; const mapping: Record<string, string> = { role: "role", experience: "experience", skills: "skills", education: "education", fullName: "fullName", email: "contactEmail", phone: "phone", location: "location", linkedIn: "linkedIn", portfolio: "portfolio", summary: "summary" }; const next = { ...inputValues }; for (const [parsed, field] of Object.entries(mapping)) { const extracted = data[parsed]?.trim(); const existing = next[field]?.trim(); if (extracted && !existing) next[field] = extracted; } setInputValues(next); saveDraft(next); };
  const handleLoadFromHistory = (histOutput: string, histInputs: Record<string, string>) => { setGenerationFallback(null); setOutput(histOutput); setInputValues(histInputs); if (histInputs._template) setSelectedTemplate(histInputs._template); };
  const handleClearDraft = async () => { setGenerationFallback(null); setOutput(""); setInputValues({}); setSelectedTemplate("classic-professional"); if (user && toolId) await supabase.from("drafts").delete().eq("user_id", user.id).eq("tool_id", toolId); toast.success("Form cleared"); };
  
  const openUpgrade = () => { setUpgradeRequired(requiredPlan); setUpgradeOpen(true); };

  return <div className="min-h-screen pt-20 pb-16 bg-background md:pl-56"><div className="container max-w-2xl"><Link to="/dashboard" className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"><ArrowLeft className="h-4 w-4" /> Back to Dashboard</Link>
    <div className="flex items-center gap-3 mb-4"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><tool.icon className="h-5 w-5" /></div><div className="flex-1"><h1 className="font-display text-xl font-bold text-foreground">{tool.name}</h1><p className="text-sm text-muted-foreground">{tool.description}</p></div>{(requiredPlan === "creator" || requiredPlan === "pro") && <span className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${requiredPlan === "pro" ? "bg-accent/10 text-accent" : "bg-primary/10 text-primary"}`}><Crown className="h-3 w-3" />Premium · coming soon</span>}</div>
    {toolLocked && <div className="mb-4 rounded-xl border border-accent/30 bg-accent/5 p-6 text-center"><Lock className="h-8 w-8 text-accent mx-auto mb-2" /><h3 className="font-display text-lg font-semibold text-foreground">Premium feature — coming soon</h3><p className="text-sm text-muted-foreground mt-1 mb-4">We are keeping the core tools free. This high-compute workflow will return later as an optional upgrade.</p><Button variant="outline" size="sm" onClick={openUpgrade}>Why is this feature locked?</Button></div>}
    
    <UsageBanner remaining={remaining} isPremium={isPro || isAdmin} tier={tier} />
    <div className="flex items-center gap-2 mb-4"><HistoryPanel toolId={tool.id} onLoad={handleLoadFromHistory} /><Button variant="outline" size="sm" onClick={handleClearDraft} className="gap-1.5"><Trash2 className="h-3.5 w-3.5" /> Clear</Button>{draftSaving && <span className="ml-auto text-xs text-muted-foreground flex items-center gap-1"><Save className="h-3 w-3 animate-pulse" /> Saving draft...</span>}{!draftSaving && user && Object.keys(inputValues).length > 0 && <span className="ml-auto text-xs text-muted-foreground flex items-center gap-1"><Check className="h-3 w-3" /> Draft saved</span>}</div>
    {toolId === "resume-builder" && <TemplateSelector selected={selectedTemplate} onSelect={(id) => { setSelectedTemplate(id); setField("_template", id); }} isPro={isPro || isAdmin} />}
    {isResumeBuilder && <div className="mb-4"><CvUploadSection onParsed={handleCvParsed} loading={loading} /></div>}
    {isResumeBuilder && <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-4 mb-4"><h3 className="font-display text-sm font-semibold text-foreground">Personal Details</h3><div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{[["fullName","Full Name","e.g., John Anderson"],["contactEmail","Email","e.g., john@example.com"],["phone","Phone","e.g., +1 (555) 123-4567"],["location","Location","e.g., San Francisco, CA"],["linkedIn","LinkedIn","e.g., linkedin.com/in/johndoe"],["portfolio","Portfolio / Website","e.g., johndoe.dev"]].map(([key,label,placeholder]) => <div key={key}><label className="mb-1.5 block text-sm font-medium text-foreground">{label}</label><Input value={inputValues[key] || ""} onChange={(e) => setField(key, e.target.value)} placeholder={placeholder} /></div>)}</div></div>}
    <div className="rounded-xl border border-border bg-card p-6 shadow-soft space-y-4">{tool.inputs.map((inp) => <ToolInputField key={inp.key} input={inp} value={inputValues[inp.key] || ""} onChange={(val) => setField(inp.key, val)} />)}<Button variant="hero" size="lg" className="mt-2 w-full" onClick={handleGenerate} disabled={loading || toolLocked || (!isAdmin && !isPro && remaining !== null && remaining <= 0)}>{loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Generating...</> : toolLocked ? <><Lock className="h-4 w-4" /> Upgrade to Use This Tool</> : remaining !== null && remaining <= 0 && !isPro && !isAdmin ? <> <Clock className="h-4 w-4" /> Daily limit reached</> : <><Sparkles className="h-4 w-4" /> Generate</>}</Button></div>
    <div className="mb-4 rounded-xl border border-border bg-card p-4 shadow-soft"><div className="mb-3 flex items-center gap-2"><Wand2 className="h-4 w-4 text-primary" /><div><h3 className="text-sm font-semibold text-foreground">Professional output controls</h3><p className="text-xs text-muted-foreground">Tone, depth and audience are included in every generation brief.</p></div></div><div className="grid gap-3 sm:grid-cols-3"><label className="text-xs font-medium text-muted-foreground">Tone<select value={outputTone} onChange={(e)=>setOutputTone(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"><option>Professional</option><option>Friendly</option><option>Bold & persuasive</option><option>Luxury</option><option>Educational</option><option>Conversational</option></select></label><label className="text-xs font-medium text-muted-foreground">Depth<select value={outputLength} onChange={(e)=>setOutputLength(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"><option>Concise</option><option>Detailed</option><option>Deep / comprehensive</option></select></label><label className="text-xs font-medium text-muted-foreground">Target audience<input value={targetAudience} onChange={(e)=>setTargetAudience(e.target.value)} placeholder="e.g. small business owners" className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground" /></label></div></div>
    {(output || loading || tool.id === "resume-builder") && <div className="mt-6 rounded-xl border border-border bg-card p-6 shadow-soft animate-fade-up"><div className="mb-4 flex items-center justify-between"><h3 className="font-display text-sm font-semibold text-foreground">{output ? "Output" : tool.id === "resume-builder" ? "Live Template Preview" : "Output"}</h3>{output && !loading && <div className="flex gap-2 flex-wrap">{isResumeBuilder && <Button variant={editingOutput ? "default" : "outline"} size="sm" onClick={() => setEditingOutput((v) => !v)}>{editingOutput ? <Eye className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}{editingOutput ? "Done editing" : "Edit"}</Button>}<Button variant="outline" size="sm" onClick={() => { void handleGenerate(); }}><RefreshCw className="h-3.5 w-3.5" /> Regenerate</Button><Button variant="outline" size="sm" onClick={() => { setOutputTone("Bold & persuasive"); setOutputLength("Deep / comprehensive"); setTargetAudience("Ideal customer"); toast.message("Refine settings applied. Generate again to create the upgraded version."); }}><Wand2 className="h-3.5 w-3.5" /> Refine</Button><Button variant="outline" size="sm" onClick={() => { setOutputLength("Deep / comprehensive"); toast.message("Deep mode selected. Generate again for a more comprehensive result."); }}><Maximize2 className="h-3.5 w-3.5" /> Expand</Button><Button variant="outline" size="sm" onClick={() => { setOutputLength("Concise"); toast.message("Concise mode selected. Generate again for a shorter result."); }}><Minimize2 className="h-3.5 w-3.5" /> Shorten</Button><Button variant="outline" size="sm" onClick={handleCopy}>{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}</Button><DownloadMenu content={output} filename={`${tool.id}-output`} previewRef={previewRef} />{getNextWorkflowStep(tool.id) && <Button variant="hero" size="sm" onClick={handleContinueWorkflow}><Sparkles className="h-3.5 w-3.5" /> {getNextWorkflowStep(tool.id)?.label}</Button>}</div>}</div>{output ? editingOutput && isResumeBuilder ? <div className="grid gap-4 lg:grid-cols-2"><div><p className="mb-2 text-xs text-muted-foreground">Edit your resume below — the preview updates live.</p><textarea value={output} onChange={(e) => setOutput(e.target.value)} className="min-h-[480px] w-full resize-y rounded-lg border border-border bg-background p-4 font-mono text-[13px] leading-relaxed text-foreground" spellCheck={false} /></div><div ref={previewRef}><ProductPreview toolId={tool.id} category={tool.category} toolName={tool.name} output={output} inputs={inputValues} templateId={selectedTemplate} /></div></div> : <div ref={previewRef}><ProductPreview toolId={tool.id} category={tool.category} toolName={tool.name} output={output} inputs={inputValues} templateId={selectedTemplate} /></div> : tool.id === "resume-builder" ? <div ref={previewRef}><ProductPreview toolId={tool.id} category={tool.category} toolName={tool.name} output={`# ${inputValues.fullName || "Your Name"}\n\n${inputValues.contactEmail || "your.email@example.com"} · ${inputValues.phone || "+1 (555) 000-0000"} · ${inputValues.location || "City, Country"}\n\n## Professional Summary\n\n${inputValues.summary || "A short professional summary will appear here once you import your CV."}\n\n## Experience\n\n${inputValues.experience || "Your work experience will appear here after importing your CV."}\n\n## Skills\n\n${inputValues.skills || "Your skills will appear here after importing your CV."}\n\n## Education\n\n${inputValues.education || "Your education will appear here after importing your CV."}`} inputs={inputValues} templateId={selectedTemplate} /></div> : <div className="rounded-lg border border-border bg-secondary/50 p-6 text-sm text-foreground"><span className="text-muted-foreground animate-pulse">Generating your {tool.name.toLowerCase()}…</span></div>}</div>}
    {tool.id === "business-in-a-box" && user && output && !loading && <BusinessExecute plan={output} hasAccess={isPro || isAdmin || trialActive} onUpgrade={() => { setUpgradeRequired("pro"); setUpgradeOpen(true); }} />}
    {tool.id === "resume-builder" && user && <JobAutoApply cvText={output || buildUserInput()} role={inputValues.role || ""} location={inputValues.location || ""} skills={inputValues.skills || ""} fullName={inputValues.fullName || ""} hasAccess={isPro || isAdmin || trialActive} useLocalAi={isAdmin} onUpgrade={() => { setUpgradeRequired("pro"); setUpgradeOpen(true); }} />}
    {generationFallback && !loading && <div className="mt-6 rounded-xl border border-accent/30 bg-accent/5 p-6 shadow-soft animate-fade-up"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-display text-sm font-semibold text-foreground">AI is paused — your brief is still ready</h3><p className="mt-1 text-sm text-muted-foreground">Built-in AI is temporarily unavailable, but your request has been turned into a complete generation brief you can copy or download and use elsewhere.</p></div><div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={handleCopyGenerationBrief}><Copy className="h-3.5 w-3.5" /> Copy brief</Button><Button variant="outline" size="sm" onClick={handleDownloadGenerationBrief}><Download className="h-3.5 w-3.5" /> Download brief</Button></div></div><div className="mt-4 rounded-lg border border-border bg-background p-4 text-sm leading-relaxed text-foreground whitespace-pre-wrap">{generationFallback.prompt}</div></div>}
    {output && !loading && <SharePanel toolName={tool.name} category={tool.category} output={output} />}
  </div><UpgradeModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} requiredPlan={upgradeRequired} /></div>;
};
export default ToolPage;