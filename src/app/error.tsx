"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="gate">
      <h1>This page hit a problem</h1>
      <p className="muted">Your orders were not affected.</p>
      <button className="button primary" onClick={reset}>Reload this page</button>
    </main>
  );
}
