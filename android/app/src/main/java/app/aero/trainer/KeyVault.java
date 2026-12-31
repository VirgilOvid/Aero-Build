package app.aero.trainer;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * API keys, the sync key and the account's key, each in its own file, encrypted with a key that never leaves the Android Keystore.
 * The file is kept out of cloud backups and device transfers, where the
 * Keystore key would be missing.
 */
final class KeyVault {

    private static final String CIPHER = "AES/GCM/NoPadding";
    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;

    private final String alias;
    private final File path;
    private final AtomicFile file;

    KeyVault(Context context) {
        this(context, "credentials");
    }

    KeyVault(Context context, String name) {
        alias = "aero." + name;
        path = new File(context.getNoBackupFilesDir(), name + ".bin");
        file = new AtomicFile(path);
    }

    /** The saved text, or null when nothing is saved. */
    synchronized String read() throws GeneralSecurityException, IOException {
        if (!path.exists()) return null;
        byte[] data = file.readFully();
        if (data.length <= IV_BYTES) throw new GeneralSecurityException("Damaged credentials file");
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(TAG_BITS, data, 0, IV_BYTES));
        return new String(cipher.doFinal(data, IV_BYTES, data.length - IV_BYTES), StandardCharsets.UTF_8);
    }

    synchronized void write(String text) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance(CIPHER);
        // The Keystore picks a fresh random IV for every write.
        cipher.init(Cipher.ENCRYPT_MODE, key());
        byte[] iv = cipher.getIV();
        if (iv.length != IV_BYTES) throw new GeneralSecurityException("Unexpected IV length");
        byte[] sealed = cipher.doFinal(text.getBytes(StandardCharsets.UTF_8));
        byte[] data = Arrays.copyOf(iv, IV_BYTES + sealed.length);
        System.arraycopy(sealed, 0, data, IV_BYTES, sealed.length);
        FileOutputStream out = file.startWrite();
        try {
            out.write(data);
            file.finishWrite(out);
        } catch (IOException e) {
            file.failWrite(out);
            throw e;
        }
    }

    synchronized void clear() throws GeneralSecurityException, IOException {
        file.delete();
        store().deleteEntry(alias);
    }

    private static KeyStore store() throws GeneralSecurityException, IOException {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private SecretKey key() throws GeneralSecurityException, IOException {
        SecretKey saved = (SecretKey) store().getKey(alias, null);
        if (saved != null) return saved;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(
            new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        );
        return generator.generateKey();
    }
}
