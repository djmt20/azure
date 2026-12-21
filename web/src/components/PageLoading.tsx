/** Shown until a page has its data. The words are read aloud, so the spinner itself is only decoration. */
export function PageLoading({ label }: { label: string }) {
  return (
    <div className="page-loading" role="status">
      <span className="page-spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}
