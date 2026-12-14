# Domain models and access

Inspect the affected entity, attributes, associations, validation, indexes,
access rules and its actual callers before choosing a shape. Reuse the app's
concepts and module boundaries; do not introduce a second entity just to avoid
understanding an existing association.

For each changed field or relationship, decide persistence, optionality,
cardinality, ownership and deletion behavior. Trace existing records, import/
export mappings and callers that assume the old type. Renaming, removing or
changing persistence can require a data migration: document the impact and
recovery strategy before execution. A model-file backup is not a database backup.

Check the mapping from user roles to module roles, then entity/attribute access,
XPath constraints and the microflows that read/write those objects. Page/button
visibility is not sufficient authorization evidence. Inspect `Apply entity access`
on the relevant microflow; do not assume it is enabled or toggle it globally.
An intentionally elevated server operation needs a scoped authorization check.

Test the permitted actor plus a relevant denied actor, including another owner's
record when ownership matters. Keep validation and permission failures visible
to the caller without leaking protected values. Do not add administrator rights
to make a failing journey pass.

For slow retrieval, inspect filters, sorting, list sizes and repeated retrieves
inside loops. Choose indexes from a demonstrated query pattern and measure the
affected workload; do not add indexes to every attribute or remove access
constraints for speed. Missing dynamic-reference coverage remains a limitation.

Official references, checked 2026-12-05; select the documentation matching the
actual project version:
- [Microflow properties and entity access](https://docs.mendix.com/refguide/microflow/)
- [Security overview](https://docs.mendix.com/refguide/security-overview/)
