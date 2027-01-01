// Embed the Cliqzen icon + version info into Cliqzen.exe with resedit (pure JS, no wine needed).
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit').then((m) => m.default ?? m);
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const ico = fs.readFileSync(path.join(__dirname, '..', 'resources', 'icon.ico'));
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);
  const iconFile = ResEdit.Data.IconFile.from(ico);
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const targets = groups.length ? groups.map((g) => ({ id: g.id, lang: g.lang })) : [{ id: 1, lang: 1033 }];
  for (const g of targets) {
    ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, iconFile.icons.map((i) => i.data));
  }
  const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const vi = vis[0] ?? ResEdit.Resource.VersionInfo.createEmpty();
  const version = context.packager.appInfo.version.split('.').map((n) => parseInt(n, 10) || 0);
  while (version.length < 4) version.push(0);
  vi.setFileVersion(...version);
  vi.setProductVersion(...version);
  const langs = vi.getAllLanguagesForStringValues();
  const lang = langs[0] ?? { lang: 1033, codepage: 1200 };
  vi.setStringValues(lang, {
    ProductName: 'Cliqzen', FileDescription: 'Cliqzen - screen recorder & auto-zoom editor', CompanyName: 'Bonna',
    LegalCopyright: '© 2026 Bonna', OriginalFilename: 'Cliqzen.exe', InternalName: 'Cliqzen',
    FileVersion: context.packager.appInfo.version, ProductVersion: context.packager.appInfo.version,
  });
  vi.outputToResourceEntries(res.entries);
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log(`  • cliqzen: icon (${targets.length} group(s)) + version info written to ${path.basename(exePath)}`);
};
