package com.gdn.notes.offline;

import android.Manifest;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Écrit un export (JSON, XLSX, CSV, TXT) dans le dossier Téléchargements d'Android.
 * Nécessaire car la WebView ne gère pas les <a download> avec une URL blob:.
 */
@CapacitorPlugin(
    name = "GdnFiles",
    permissions = @Permission(
        alias = "writeDownloads",
        strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
    )
)
public class GdnFilesPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        // Android 10+ : MediaStore, aucune permission requise.
        // Android 7-9 : écriture dans le dossier public, permission à demander.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                getPermissionState("writeDownloads") != PermissionState.GRANTED) {
            requestPermissionForAlias("writeDownloads", call, "saveAfterPermission");
            return;
        }
        writeExport(call);
    }

    @PermissionCallback
    private void saveAfterPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
                getPermissionState("writeDownloads") != PermissionState.GRANTED) {
            call.reject("Permission de stockage refusée", "PERMISSION_DENIED");
            return;
        }
        writeExport(call);
    }

    private String safeName(String name) {
        if (name == null) return "export.bin";
        String clean = name.replace('\\', '/');
        clean = clean.substring(clean.lastIndexOf('/') + 1).replace("..", "").trim();
        if (clean.isEmpty()) return "export.bin";
        return clean.substring(0, Math.min(120, clean.length()));
    }

    private String safeMime(String mime) {
        if (mime == null) return "application/octet-stream";
        String clean = mime.split(";", 2)[0].trim();
        return clean.isEmpty() ? "application/octet-stream" : clean;
    }

    private void writeExport(PluginCall call) {
        String name = safeName(call.getString("name", "export.bin"));
        String base64 = call.getString("base64", "");
        String mime = safeMime(call.getString("mime", "application/octet-stream"));
        Uri uri = null;

        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                values.put(MediaStore.Downloads.IS_PENDING, 1);

                uri = getContext().getContentResolver()
                        .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new Exception("Insert MediaStore impossible");

                try (OutputStream os = getContext().getContentResolver().openOutputStream(uri)) {
                    if (os == null) throw new Exception("Flux de sortie indisponible");
                    os.write(bytes);
                    os.flush();
                }

                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                if (getContext().getContentResolver().update(uri, values, null, null) == 0) {
                    throw new Exception("Finalisation MediaStore impossible");
                }
            } else {
                File dir = new File(Environment.getExternalStorageDirectory(), Environment.DIRECTORY_DOWNLOADS);
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Création du dossier impossible");
                File file = new File(dir, name);
                try (FileOutputStream fos = new FileOutputStream(file)) {
                    fos.write(bytes);
                    fos.flush();
                }
            }

            JSObject result = new JSObject();
            result.put("path", name);
            call.resolve(result);
        } catch (Exception error) {
            // Ne laisse pas une ligne IS_PENDING invisible si l'écriture a échoué.
            if (uri != null) {
                try {
                    getContext().getContentResolver().delete(uri, null, null);
                } catch (Exception ignored) {
                    try {
                        ContentValues reset = new ContentValues();
                        reset.put(MediaStore.Downloads.IS_PENDING, 0);
                        getContext().getContentResolver().update(uri, reset, null, null);
                    } catch (Exception ignoredAgain) {
                        // Rien de plus à faire : l'erreur d'origine est signalée au JS.
                    }
                }
            }
            String message = error.getMessage() != null ? error.getMessage() : "Échec de la sauvegarde";
            call.reject(message, "SAVE_FAILED");
        }
    }
}
