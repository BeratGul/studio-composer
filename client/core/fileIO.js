"use strict";
window.SCPanelFactories.files = function createFileIO(panel) {
    const { fs } = panel.environment;

    function writeFileAtomicSync(outPath, dataBuf) {
        const tmp = outPath + ".tmp";
        try {
            fs.writeFileSync(tmp, dataBuf);
            fs.renameSync(tmp, outPath);
        } catch (err) {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_e) {}
            throw err;
        }
    }

    return { writeFileAtomicSync };
};
