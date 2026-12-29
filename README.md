<h1 align="center">Nocturne</h1>

<p align="center">
  Somewhere in your building, a light is on for nobody.<br>
  Switch it off tonight, and every night after.
</p>

<p align="center">
  <a href="https://nocturne-blue-delta.vercel.app/tonight/index.html"><img src="assets/images/readme/start.png" width="266" alt="Switch off a light tonight"></a><br>
  Free, no account, works on your phone
</p>

<p align="center">
  <a href="https://nocturne-blue-delta.vercel.app/tonight/index.html"><img src="assets/images/readme/hero.webp" width="1000" alt="Light where it is needed. Darkness where it is not. A phone shows Nocturne's record of a front sign as a wall of windows, one for each night, dark for the 25 of 27 nights it was off."></a><br>
  <sub>The screens are real. The sign and its record are invented.</sub>
</p>

<p align="center">
  <strong>One light. One responsible person. One morning record.</strong><br>
  <a href="https://nocturne-blue-delta.vercel.app/tonight/index.html">Try the browser tool</a> ·
  <a href="https://nocturne-blue-delta.vercel.app/examples/restoration/report.html">Explore the district planner</a> ·
  <a href="#whats-proven-and-what-isnt">Evidence and limits</a>
</p>

## It was never anyone's job

Buildings already have the switches, timers and blinds. What's missing is a person, a time, and a way to know it happened. Nocturne gives you those three, with nothing to install or buy.

### In the evening, set it up

<p align="center"><img src="assets/images/readme/evening.webp" width="1000" alt="Pick a light. Name a person. A phone at dusk asks who switches it off and what must stay lit."></p>

Say which light, the hours nobody needs it, who switches it off, and what must stay lit. It won't start until the owner has agreed.

### At night, someone switches it off

<p align="center"><img src="assets/images/readme/night.webp" width="1000" alt="Every night after that. A printed closing sheet lists the switch, the hours, the person, and a row to initial for each night."></p>

Reminders repeat in the calendar your staff already use, and a printed sheet goes up by the switch. Nocturne never controls the light. A person does.

### In the morning, check

<p align="center"><img src="assets/images/readme/morning.webp" width="1000" alt="One tap in the morning. A phone at sunrise asks: did it stay off? The answers are done, skipped or problem."></p>

Done, skipped or problem. A night nobody checked never counts as done.

## A record you can show people

Nights done. Hours off after dark. Estimated electricity, if you know the wattage. Share it with the owner, a tenant or the building next door.

- **It stays with you.** What you enter is kept in your browser, and the page is blocked from contacting any server. The optional Google Calendar links do send the light's name and times to Google.
- **It doesn't flatter.** The record is what people reported, not a measurement. Blinds earn no electricity credit, and only hours between sunset and sunrise count.
- **It has limits.** There is one record per browser, so two people with two phones have two records. Download a backup to move or keep yours. You can choose from 17 cities.

[See exactly how it counts](docs/TONIGHT.md#the-version-in-your-browser).

## Then the whole district

<p align="center"><a href="https://nocturne-blue-delta.vercel.app/examples/restoration/report.html"><img src="assets/images/restoration-report.jpg" width="1000" alt="A restoration report for an invented district: every modeled target can be reached for 6,550 dollars of an 8,000 dollar budget."></a></p>

Set a target for the night sky. Nocturne's planner compares changes to buildings, signs, sports fields and streetlights, and finds the least costly set that meets it in the model you give it. It runs on your own computer and never controls a light.

[Open this example report](https://nocturne-blue-delta.vercel.app/examples/restoration/report.html), try the [Washington, DC estimates](https://nocturne-blue-delta.vercel.app/docs/brief.html), or watch a [simulated night of streetlights](https://nocturne-blue-delta.vercel.app/console/index.html).

## Quick start

The browser tool needs none of this. The planner needs Python 3.10 or newer.

```bash
git clone https://github.com/topherchris420/nocturne.git
cd nocturne
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -e ".[dev]"
nocturne app
```

On Windows, follow the [PowerShell steps](docs/GUIDE.md#install). The [guide](docs/GUIDE.md) covers everything else: every command, worked examples, and the numbers behind the Washington estimates.

## What's proven, and what isn't

Nocturne is a research prototype. The tools run today, but what the planner tells you is a model, not a measurement.

- **It isn't connected to any city's lighting.** Contracts, equipment tests and safety reviews are still to be done, and the software records them instead of assuming them.
- **The Washington figures are estimates.** The district examples use invented data.
- **No building has been measured yet.** No owner has been recruited and no physical result is claimed. The [one-building field pilot](docs/FIELD_PILOT.md) is designed to change that.

**Own a building?** You could be the first. Read [what the pilot would ask of you](docs/FOR_BUILDING_OWNERS.md), or see [what each kind of claim here means](docs/CLAIMS.md).

## Documentation

| Read this | For |
|---|---|
| [The guide](docs/GUIDE.md) | Installing, planning, every command, worked examples and what still needs field work. |
| [DC Tonight](docs/TONIGHT.md) | How the browser tool counts, a first-night procedure, closing routines and official reporting routes. |
| [For building owners](docs/FOR_BUILDING_OWNERS.md) | What the pilot asks of a participating owner, what it won't do, and how to stop. |
| [One-building field pilot](docs/FIELD_PILOT.md) | The randomized trial: permission, calibration, controls, preregistered measurements and reporting rules. |
| [Evidence ladder](docs/CLAIMS.md) | What counts as designed, simulated, owner-reported, field-measured or deployed. |
| [Restoration workflow](docs/RESTORATION.md) | Project files, units, solver guarantees, ranges, physical derivation, trial design and analysis. |
| [Integration](docs/INTEGRATION.md) | Controller limits, readiness approvals, and checking what a city's system actually loaded. |
| [Synthetic example](examples/restoration/README.md) | Inputs, provenance, generated results and how to reproduce them. |
| [DC playbook](docs/PLAYBOOK.md) | Rollout, costs, measurement plan and governance. |
| [Evidence review](docs/EVIDENCE.md) | Supporting research, contrary findings and limitations. |
| [Technology proposal](docs/TECHNOLOGY.md) | Controls, optics, spectrum, sensors and measurement options, with costs and readiness. |
| [Engineering reference](docs/ENGINEERING.md) | Controller behavior, specification corrections, security and simulation details. |
| [DC inventory notes](data/dc/README.md) | Data source, aggregation and fixture classification. |
| [Controller](vdl7/controller.py), [command line](vdl7/cli.py), [tests](tests/) | The code, and how it is checked. |

Built by **Christopher Woodyard / Vers3Dynamics**, with Washington, DC as the worked example. Nocturne began as the reference implementation for **VD-DSL-SPEC-001 RevA, DC Dark-Sky Lighting Engineering Specification** (Christopher Woodyard, Vers3Dynamics, October 2026), and the engineering reference preserves that detail.

Released under the [MIT license](LICENSE).
