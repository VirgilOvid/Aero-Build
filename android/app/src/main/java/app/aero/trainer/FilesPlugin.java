package app.aero.trainer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;

/**
 * Files that leave the app. The page writes one into the cache, piece by piece,
 * and then the rider shares it or picks a place to keep it.
 */
@CapacitorPlugin(name = "AeroFiles")
public class FilesPlugin extends Plugin {

    /** An app that receives a file may read it some time after the share sheet closes. */
    private static final long KEEP_MS = 60 * 60 * 1000;
    private static final String BINARY = "application/octet-stream";

    @Override
    public void load() {
        clean();
    }

    @PluginMethod
    public void write(PluginCall call) {
        File file = file(call);
        boolean first = call.getBoolean("first", false);
        if (first) {
            clean();
            // A new file, not new contents: another app may still be reading the old one.
            file.delete();
        }
        try {
            Files.createDirectories(file.getParentFile().toPath());
            byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            try (FileOutputStream out = new FileOutputStream(file, true)) {
                out.write(data);
            }
            call.resolve();
        } catch (IOException | IllegalArgumentException e) {
            file.delete();
            call.reject("Could not write the file. Check the free space on this phone.");
        }
    }

    @PluginMethod
    public void share(PluginCall call) {
        File file = file(call);
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND)
            // Android takes .fit for an astronomy picture, and would offer photo apps.
            .setType(file.getName().endsWith(".fit") ? BINARY : type(file))
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // The permission to read covers the clip data, not the extras.
        send.setClipData(ClipData.newRawUri(null, uri));
        getActivity().startActivity(Intent.createChooser(send, null));
        call.resolve();
    }

    @PluginMethod
    public void save(PluginCall call) {
        File file = file(call);
        Intent pick = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type(file))
            .putExtra(Intent.EXTRA_TITLE, file.getName());
        try {
            startActivityForResult(call, pick, "picked");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone can't choose a folder. Share the file instead.");
        }
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri target = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || target == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        File file = file(call);
        ContentResolver resolver = getContext().getContentResolver();
        // Off the main thread: a backup is large, and the place can be a cloud folder.
        getBridge().execute(() -> {
            try (OutputStream out = resolver.openOutputStream(target, "wt")) {
                if (out == null) throw new FileNotFoundException();
                Files.copy(file.toPath(), out);
            } catch (IOException | RuntimeException e) {
                remove(resolver, target);
                call.reject("Could not save the file there. Choose another place.");
                return;
            }
            file.delete();
            call.resolve(new JSObject().put("saved", true));
        });
    }

    /** Half a backup must not stay behind under a name that looks complete. */
    private static void remove(ContentResolver resolver, Uri target) {
        try {
            DocumentsContract.deleteDocument(resolver, target);
        } catch (FileNotFoundException | RuntimeException e) {
            // Not every place allows it.
        }
    }

    private File folder() {
        return new File(getContext().getCacheDir(), "exports");
    }

    /** The name only, so a page can't reach the app's other files. */
    private File file(PluginCall call) {
        String name = new File(call.getString("name", "")).getName();
        return new File(folder(), name.isEmpty() || name.startsWith(".") ? "Aero" : name);
    }

    /** The phone's own type for the name, so that a second copy is "Ride (1).fit" and not "Ride.fit (1)". */
    private static String type(File file) {
        String name = file.getName();
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.') + 1));
        return type == null ? BINARY : type;
    }

    private void clean() {
        File[] files = folder().listFiles();
        if (files == null) return;
        long limit = System.currentTimeMillis() - KEEP_MS;
        for (File file : files) if (file.lastModified() < limit) file.delete();
    }
}
