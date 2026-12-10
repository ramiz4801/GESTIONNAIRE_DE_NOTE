'use strict';

const { contextBridge } = require('electron');

// Permet à l'application de désactiver le Service Worker :
// les fichiers sont déjà embarqués dans l'application de bureau.
contextBridge.exposeInMainWorld('GDN_DESKTOP', true);
