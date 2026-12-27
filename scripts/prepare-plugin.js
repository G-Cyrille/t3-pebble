'use strict';
// The phone loads one standalone plugin script, without the PKJS module loader.
require('esbuild').buildSync({
  entryPoints: ['src/plugin/index.js'], bundle: true, platform: 'browser',
  target: 'es2018', outfile: 'src/plugin/bundle.js', minify: true
});
