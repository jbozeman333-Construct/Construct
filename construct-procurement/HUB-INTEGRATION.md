# Construct Procurement — All Platforms integration

Production URL: https://construct-procurement-production.up.railway.app/

Add the following entry to the **All Platforms** catalog on the Construct Workspace Hub:

- **Name:** Construct Procurement
- **Tagline:** Better bids. Better building.
- **Description:** Discover and publish procurement notices. Manage RFPs, RFQs, sealed responses, vendor questions, addenda, saved opportunities and selections.
- **Category:** Procurement & Sourcing
- **Route / External URL:** https://construct-procurement-production.up.railway.app/
- **Badge:** Beta
- **Icon suggestion:** clipboard-list / file-text

Example card for a React/TypeScript hub:

```tsx
<a
  href="https://construct-procurement-production.up.railway.app/"
  className="platform-card"
  aria-label="Open Construct Procurement"
>
  <div className="platform-icon">▣</div>
  <h3>Construct Procurement</h3>
  <p>Public and private solicitations, sealed proposals, addenda and bid tracking.</p>
  <span>Open platform →</span>
</a>
```

The separate Construct Workspace Hub at `construct-workspace-hub.energeticmarmot16.chatgpt.site` is not represented by the two source services currently checked into this repository. This file specifies the exact catalog integration; it does not claim the hub itself was edited.

## Boundaries of this beta
- Uses shared Construct account records but its own session cookie.
- Public and private opportunities are **user posted**, not a live GPR data feed.
- Solicitation documents and bid attachments currently use HTTPS links rather than hosted file uploads.
- Administrative selection does not create a signed contract.
- Agencies must independently comply with required statutory notices, official procurement systems, and records retention obligations.
- Require organization verification, audit immutability, disclosure/accessibility checks, antivirus scanning, and retention controls before handling regulated procurement at scale.
