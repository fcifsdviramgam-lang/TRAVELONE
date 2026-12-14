'use strict';
// The release lives in the site's private storage. Verify it before loading any code.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {unzipSync} = require('fflate');
const filename = 'ketan365_other_operation_admin_shortcut_20261214.zip';
const digest = 'ad35a39e079563ecdc245226b3c7a45b0023c2173a942abe8f98ce1ccaa83170';
const startupMigrationDigest = '8cf10f835e908566048648b51bb626b038828e6bfb057599de8ea87a3da6a396';

function unpack(storage) {
  const archive = fs.readFileSync(path.join(storage, filename));
  if (createHash('sha256').update(archive).digest('hex') !== digest)
    throw new Error('Release digest mismatch');
  const dest = path.join(__dirname,'private-release-'+digest.slice(0,16));
  if (!fs.existsSync(dest)) {
    const tmp = fs.mkdtempSync(path.join(__dirname,'.unpack-'));
    for (const [name, content] of Object.entries(unzipSync(archive))) {
      if (name.endsWith('/')) continue;
      const file = path.resolve(tmp,name);
      if (!file.startsWith(tmp+path.sep)) throw new Error('Invalid path');
      fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
      fs.writeFileSync(file, content,{mode:0o600,flag:'wx'});
    }
    try { fs.renameSync(tmp,dest); }
    catch(err) { if (!fs.existsSync(dest)) throw err; }
  }
  return dest;
}

function applyStartupMigration(dir) {
  const migration = fs.readFileSync(path.join(__dirname,'upgrade.py'));
  if (createHash('sha256').update(migration).digest('hex') !== startupMigrationDigest)
    throw new Error('Startup migration digest mismatch');
  fs.writeFileSync(path.join(dir,'app','upgrade.py'),migration,{mode:0o600});
}

function start() {
  const storage = path.resolve(fs.realpathSync(__dirname),'../../..');
  const dir = unpack(storage);
  applyStartupMigration(dir);
  const {application,config} = require(path.join(dir,'server.cjs'));
  return application(config(process.env));
}
module.exports = {start,unpack,applyStartupMigration};
