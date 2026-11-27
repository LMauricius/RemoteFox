# [*] Properties of every type
    done: boolean
    effort: number
    spent: number
    started: datetime

# [Feature] A planned capability, written by the maintainer; its description is the spec, its subtasks are Features or Tasks; kept in `Roadmap/`
    $meta:
      color: '#e1ff00'

Blocks:
- [Feature] Blocked by

Useful:
- [Note] Useful for

# [Task] A concrete implementation step, written when implementation of a Feature starts
    $meta:
      color: '#0390fc'

Blocks:
- [Task] Blocked by

Fixes:
- [Bug] Fixed by
- [Known issue] Fixed by

Useful:
- [Note] Useful for

# [Known issue] A confirmed defect in existing code that should be fixed; its description states the fix; kept in `Issues/`, one file per topic
    $meta:
      color: '#d4145a'
    Severity:
      type: string
      enum: [security, runtime, compat, latent]
      description: security = exposure to the LAN or to web pages; runtime = wrong behavior for users; compat = fails on specific sites, browsers or system setups; latent = fails only under future changes or rare inputs
    File:
      type: string
      description: Path relative to the repository root

Useful:
- [Note] Useful for

# [Bug] A known limitation or accepted minor defect in existing code; kept in `Issues/`, one file per topic
    $meta:
      color: '#ff513a'
    Severity:
      type: string
      enum: [security, runtime, compat, latent]
      description: security = exposure to the LAN or to web pages; runtime = wrong behavior for users; compat = fails on specific sites, browsers or system setups; latent = fails only under future changes or rare inputs
    File:
      type: string
      description: Path relative to the repository root

Useful:
- [Note] Useful for

# [Note] Lasting knowledge (design rules, conventions, pitfalls) that outlives a single Feature; kept in `Notes/`
    $meta:
      color: '#8359d0'
