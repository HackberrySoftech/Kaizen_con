import { useEffect, useRef, useState } from "react";
import Swal from "sweetalert2";
import { publishClinicalSummary } from "../../api/ApiPath";
import { useToast } from "../../context/ToastContext";
import { PdfFileIcon } from "../../icons/conferenceIcons";
import { createDocxEditor, downloadFile, DOCX_MIME, type DocxEditor } from "../../utils/docxEditor";

/** document limit from POST /api/clinical/summary/publish. */
const MAX_DOCX_BYTES = 25 * 1024 * 1024;

export interface SessionReport {
  file: File;
  scheduleId: number;
  scheduleTitle: string;
  speakerAudioPath: string | null;
  /** True once the text was edited or an edited file was uploaded. */
  edited: boolean;
  published: boolean;
}

interface SessionReportModalProps {
  report: SessionReport;
  onChange: (report: SessionReport) => void;
  onClose: () => void;
}

export default function SessionReportModal({ report, onChange, onClose }: SessionReportModalProps) {
  const { success, error: toastError } = useToast();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<DocxEditor | null>(null);
  // The file the editor shows. Saving edits must not reload the editor, only an upload does.
  const [sourceFile, setSourceFile] = useState<File>(report.file);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasNewEdits, setHasNewEdits] = useState(false);
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;
    let cancelled = false;
    let editor: DocxEditor | null = null;
    const page = document.createElement("div");
    container.appendChild(page);
    setIsLoading(true);
    setLoadError(null);
    setHasNewEdits(false);

    createDocxEditor(sourceFile, page, () => setHasNewEdits(true))
      .then((created) => {
        if (cancelled) {
          created.destroy();
          return;
        }
        editor = created;
        editorRef.current = created;
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "The Word document could not be opened.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
      editor?.destroy();
      editorRef.current = null;
      page.remove();
    };
  }, [sourceFile]);

  /** Report with the edits on screen written into its DOCX. */
  const getCurrentReport = async (): Promise<SessionReport> => {
    const editor = editorRef.current;
    if (!editor?.isDirty()) return report;
    const file = await editor.toFile(report.file.name);
    return { ...report, file, edited: true, published: report.published && !hasNewEdits };
  };

  const run = async (action: () => Promise<void>, fallback: string) => {
    setBusy(true);
    try {
      await action();
    } catch (err: unknown) {
      toastError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  };

  const handleClose = () =>
    run(async () => {
      onChange(await getCurrentReport());
      onClose();
    }, "Your edits could not be saved.");

  const handleDownload = () =>
    run(async () => {
      downloadFile((await getCurrentReport()).file);
    }, "The Word document could not be created.");

  const handleUpload = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".docx")) {
      toastError("Please choose a Word document (.docx).");
      return;
    }
    if (file.size > MAX_DOCX_BYTES) {
      toastError("The Word document must be 25 MB or smaller.");
      return;
    }
    if (hasNewEdits) {
      const result = await Swal.fire({
        title: "Replace this document?",
        text: "The edits you made here will be replaced by the file you uploaded.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#AA2D7B",
        cancelButtonColor: "#6B7280",
        confirmButtonText: "Yes, replace it",
      });
      if (!result.isConfirmed) return;
    }
    const docx = new File([file], file.name, { type: DOCX_MIME });
    onChange({ ...report, file: docx, edited: true, published: false });
    setSourceFile(docx);
  };

  const handlePublish = () =>
    run(async () => {
      const current = await getCurrentReport();
      if (current.file.size > MAX_DOCX_BYTES) {
        throw new Error("The Word document must be 25 MB or smaller.");
      }
      const result = await Swal.fire({
        title: "Publish session report?",
        text: `This replaces the current PDF of "${report.scheduleTitle}"${
          notify ? " and sends a notification to every delegate." : ". Delegates will not be notified."
        }`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#AA2D7B",
        cancelButtonColor: "#6B7280",
        confirmButtonText: "Yes, publish it",
      });
      if (!result.isConfirmed) return;

      setIsPublishing(true);
      try {
        await publishClinicalSummary({ scheduleId: current.scheduleId, document: current.file, notify });
        setHasNewEdits(false);
        onChange({ ...current, published: true });
        success(notify ? "Session report published and delegates notified." : "Session report published.");
      } finally {
        setIsPublishing(false);
      }
    }, "Failed to publish the session report.");

  const isPublished = report.published && !hasNewEdits;
  const status = isPublished ? "Published" : hasNewEdits || report.edited ? "Edited" : "Generated";
  const disabled = busy || isLoading;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/50 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="session-report-title"
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-5xl w-full h-[94vh] border border-gray-200 dark:border-gray-700 flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 dark:border-gray-700 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 shrink-0 rounded-lg bg-brand-100 dark:bg-brand-900/50 text-brand-500 dark:text-brand-300 flex items-center justify-center">
              <PdfFileIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="session-report-title" className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <span>Edit Session Report</span>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {status}
                </span>
              </h3>
              <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                {report.scheduleTitle} · {report.file.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={busy}
            aria-label="Close"
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <p className="px-5 py-2 text-[11px] text-gray-600 dark:text-gray-300 bg-gray-50 dark:bg-gray-900/60 border-b border-gray-100 dark:border-gray-700">
          Click any text to edit it. To change formatting, images, headers or footers, download the file, edit it in Word, then upload it here.
        </p>

        <div className="flex-1 min-h-0 overflow-y-auto bg-gray-200 dark:bg-gray-950 p-3 sm:p-6">
          {isLoading && <p className="py-16 text-center text-sm text-gray-500">Opening document...</p>}
          {loadError && (
            <p role="alert" className="py-16 text-center text-sm text-rose-600 dark:text-rose-400">
              {loadError}
            </p>
          )}
          <div
            ref={hostRef}
            className={`mx-auto max-w-[816px] bg-white text-black shadow-md px-6 py-8 sm:px-16 sm:py-14 text-[11pt] leading-normal [&_[data-body]:hover]:bg-pink-50/60 [&_[data-body]:focus]:bg-pink-50 [&_[data-body]:focus]:ring-1 [&_[data-body]:focus]:ring-[#AA2D7B]/40 ${
              isLoading || loadError ? "hidden" : ""
            }`}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 dark:border-gray-700">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownload}
              disabled={disabled}
              className="px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              Download DOCX
            </button>
            <label
              className={`px-3.5 py-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 text-xs font-semibold text-gray-700 dark:text-gray-200 transition-colors focus-within:ring-2 focus-within:ring-brand-500 ${
                disabled ? "opacity-50 pointer-events-none" : "cursor-pointer"
              }`}
            >
              Upload edited DOCX
              <input
                type="file"
                accept={`.docx,${DOCX_MIME}`}
                disabled={disabled}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) handleUpload(file);
                }}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={notify}
                disabled={busy}
                onChange={(e) => setNotify(e.target.checked)}
                className="w-4 h-4 accent-[#AA2D7B]"
              />
              Notify all delegates
            </label>
            <button
              type="button"
              onClick={handlePublish}
              disabled={disabled || !!loadError}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-brand-500 hover:bg-brand-600 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isPublishing && (
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              {isPublishing ? "Publishing..." : isPublished ? "Publish Again" : "Publish Report"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
