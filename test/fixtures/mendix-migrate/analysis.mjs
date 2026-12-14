export function graph(revision, source) {
  const sources = [source];
  return { schema: 1, sourceRevision: revision,
    coverage: Object.fromEntries(["inventory", "entrypoints", "references", "dynamic"].map(key => [key, { status: "COMPLETE", reason: `Inspected fixture ${key}; not a real Mendix extraction`, sources }])),
    nodes: [
      { id: "Orders.Page", kind: "page", entrypoint: true, disposition: "KEEP", reason: "Navigation entrypoint", sources, obligations: [{ id: "create-order", summary: "Create valid orders and reject invalid quantities", features: ["orders"], cases: ["positive", "negative"] }] },
      { id: "Orders.Save", kind: "microflow", entrypoint: false, disposition: "KEEP", reason: "Page action", sources, obligations: [{ id: "save-order", summary: "Persist atomically", features: ["orders"], cases: ["success", "rollback"] }] },
      { id: "Orders.Legacy", kind: "microflow", entrypoint: false, disposition: "DROP", reason: "No runtime entrypoint or static/dynamic references in complete fixture scope", sources, obligations: [] }
    ], edges: [{ from: "Orders.Page", to: "Orders.Save", kind: "PAGE", sources }], unknowns: [] };
}
