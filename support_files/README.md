# Windows helpers

Build with PowerShell 5.1 and the Windows .NET Framework C# compiler. Choose a separate output folder to leave the installed panel intact.

```powershell
.\support_files\build.ps1 -OutputDirectory ..\sc-helpers
.\tests\helpers.ps1 -HelperDirectory ..\sc-helpers
```

| Helper | Origin and contract | Offline checks |
| --- | --- | --- |
| `SC_PProCmd` | Existing project C# source. Accepts Premiere commands or `--daemon`. | Menu catalog self-test and daemon protocol in the regression suite |
| `SC_ThumbGen` | C# recovered from the project's managed executable with ILSpy. Takes a source, a target PNG, width and height. | Generates and reopens a temporary thumbnail through Windows Shell |
| `SC_ExportMogrt` | C# recovered from the project's managed executable with ILSpy. Takes a save directory and an optional name, and replies with JSON. | Missing arguments, filename cleanup, duplicate names and incomplete files |
| `SC_Clipboard` | Independent Windows Forms implementation of the `copy <source>` and `paste <target>` interface used in `client/clipboardImage.js`. Exit code 2 indicates that no image is available. | PNG color and alpha round trip in memory. No access to the system clipboard. |

Recovered files contain reconstructed local names. The original authoring source and a byte-identical compiler environment were unavailable. The checked-in clipboard executable identifies itself as Copy Pasta from Plugin Play LLC. The independent replacement uses only the interface expected by the panel.

Existing installed executables stay in place during development. The package script compiles all four helpers from source and ships only the new executables and the export presets from this folder. Before distributing a build, check clipboard interchange and real Premiere export in a disposable Adobe project using the release checklist in `CONVENTIONS.md`.
