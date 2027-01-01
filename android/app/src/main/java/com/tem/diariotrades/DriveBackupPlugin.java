package com.tem.diariotrades;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.DocumentsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Backup numa pasta escolhida pelo seletor do Android (Drive, Downloads...),
 * sem login dentro do app. Mesmo padrao do FilesPlugin do Minerador:
 * permissao persistente, procurar o arquivo pelo nome antes de criar e
 * reescrever pelo documento existente (createDocument criaria duplicado).
 */
@CapacitorPlugin(name = "DriveBackup")
public class DriveBackupPlugin extends Plugin {

    private static final ExecutorService IO = Executors.newSingleThreadExecutor();
    private static final String[] PROJ = new String[] {
        DocumentsContract.Document.COLUMN_DOCUMENT_ID,
        DocumentsContract.Document.COLUMN_DISPLAY_NAME,
        DocumentsContract.Document.COLUMN_MIME_TYPE,
        DocumentsContract.Document.COLUMN_SIZE,
        DocumentsContract.Document.COLUMN_LAST_MODIFIED
    };

    // ---------- escolher a pasta ----------

    @PluginMethod
    public void pickFolder(PluginCall call) {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
            startActivityForResult(call, i, "folderPicked");
        } catch (Exception e) {
            call.reject("Não consegui abrir o seletor de pasta.");
        }
    }

    @ActivityCallback
    private void folderPicked(PluginCall call, ActivityResult res) {
        if (call == null) return;
        Intent d = res.getData();
        if (res.getResultCode() != Activity.RESULT_OK || d == null || d.getData() == null) {
            JSObject r = new JSObject();
            r.put("cancelled", true);
            call.resolve(r);
            return;
        }
        Uri u = d.getData();
        try {
            int flags = d.getFlags() & (Intent.FLAG_GRANT_READ_URI_PERMISSION
                | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getContext().getContentResolver().takePersistableUriPermission(u, flags);
        } catch (Exception e) {
            call.reject("O Android não deixou guardar a permissão dessa pasta. Escolha outra pasta.");
            return;
        }
        JSObject r = new JSObject();
        r.put("uri", u.toString());
        String name = docName(u, DocumentsContract.getTreeDocumentId(u));
        r.put("name", name == null ? "Pasta escolhida" : name);
        call.resolve(r);
    }

    // ---------- gravar / ler arquivo pelo nome ----------

    @PluginMethod
    public void writeFile(final PluginCall call) {
        final String s = call.getString("uri");
        final String name = call.getString("name");
        final String content = call.getString("content");
        IO.execute(() -> {
            try {
                if (s == null || name == null || content == null) throw new Exception("pedido inválido");
                if (name.contains("/") || name.contains("\\")) throw new Exception("nome de arquivo inválido");
                Uri tree = Uri.parse(s);
                ContentResolver cr = getContext().getContentResolver();
                byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
                String docId = findDocId(tree, name);
                Uri docUri;
                boolean created = false;
                if (docId != null) {
                    docUri = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
                } else {
                    String treeDoc = DocumentsContract.getTreeDocumentId(tree);
                    docUri = DocumentsContract.createDocument(cr,
                        DocumentsContract.buildDocumentUriUsingTree(tree, treeDoc),
                        "application/json", name);
                    if (docUri == null) throw new Exception("A pasta não deixou criar o arquivo de backup.");
                    created = true;
                }
                OutputStream out;
                try { out = cr.openOutputStream(docUri, "wt"); }
                catch (Exception e) { out = cr.openOutputStream(docUri, "w"); }
                if (out == null) throw new Exception("Não consegui abrir o arquivo de backup para gravar.");
                try (OutputStream o = out) { o.write(bytes); o.flush(); }
                JSObject r = new JSObject();
                r.put("name", name);
                r.put("bytes", bytes.length);
                r.put("created", created);
                call.resolve(r);
            } catch (SecurityException e) {
                call.reject("O app perdeu a permissão dessa pasta. Escolha a pasta de novo em Ajustes.");
            } catch (Exception e) {
                call.reject(plain(e, "Não consegui gravar na pasta escolhida. Confira a conexão e o espaço no Drive e tente de novo."));
            }
        });
    }

    @PluginMethod
    public void readFile(final PluginCall call) {
        final String s = call.getString("uri");
        final String name = call.getString("name");
        IO.execute(() -> {
            try {
                if (s == null || name == null) throw new Exception("pedido inválido");
                Uri tree = Uri.parse(s);
                String docId = findDocId(tree, name);
                if (docId == null) {
                    call.reject("Não achei o arquivo de backup nessa pasta. Faça um backup primeiro.");
                    return;
                }
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
                InputStream in = getContext().getContentResolver().openInputStream(docUri);
                if (in == null) throw new Exception("Não consegui abrir o arquivo de backup para ler.");
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                try (InputStream i = in) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = i.read(buf)) > 0) bos.write(buf, 0, n);
                }
                JSObject r = new JSObject();
                r.put("name", name);
                r.put("bytes", bos.size());
                r.put("content", bos.toString("UTF-8"));
                call.resolve(r);
            } catch (SecurityException e) {
                call.reject("O app perdeu a permissão dessa pasta. Escolha a pasta de novo em Ajustes.");
            } catch (Exception e) {
                call.reject(plain(e, "Não consegui ler o backup da pasta. Confira a conexão e tente de novo."));
            }
        });
    }

    @PluginMethod
    public void status(final PluginCall call) {
        final String s = call.getString("uri");
        IO.execute(() -> {
            JSObject r = new JSObject();
            try {
                if (s == null) throw new Exception("sem pasta");
                Uri tree = Uri.parse(s);
                boolean perm = false;
                for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) {
                    if (p.getUri().equals(tree) && p.isReadPermission() && p.isWritePermission()) perm = true;
                }
                String name = docName(tree, DocumentsContract.getTreeDocumentId(tree));
                r.put("ok", perm);
                r.put("persisted", perm);
                r.put("name", name == null ? "" : name);
                if (!perm) r.put("error", "O app perdeu a permissão dessa pasta. Escolha a pasta de novo em Ajustes.");
            } catch (Exception e) {
                r.put("ok", false);
                r.put("persisted", false);
                r.put("error", "Não consegui acessar a pasta escolhida. Escolha a pasta de novo em Ajustes.");
            }
            call.resolve(r);
        });
    }

    // ---------- utilidades ----------

    private String plain(Exception e, String fallback) {
        String m = e.getMessage();
        if (m != null && m.length() < 160 && !m.contains("{") && !m.contains("<")
                && (m.contains("pasta") || m.contains("backup") || m.contains("arquivo"))) return m;
        return fallback;
    }

    private String docName(Uri tree, String docId) {
        Cursor c = null;
        try {
            Uri doc = DocumentsContract.buildDocumentUriUsingTree(tree, docId);
            c = getContext().getContentResolver().query(doc,
                new String[] { DocumentsContract.Document.COLUMN_DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception e) { /* sem nome */ }
        finally { if (c != null) c.close(); }
        return null;
    }

    /**
     * Acha o documento pelo nome exato: consulta com selecao, busca do provedor
     * e, por fim, a listagem da pasta. Se ja houver duplicados, devolve o mais
     * recente (nunca apaga nada). Sem isso, gravar criaria um segundo arquivo
     * com o mesmo nome a cada backup.
     */
    private String findDocId(Uri tree, String name) {
        String treeDoc = DocumentsContract.getTreeDocumentId(tree);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, treeDoc);
        ContentResolver cr = getContext().getContentResolver();
        try {
            Bundle b = new Bundle();
            b.putString(ContentResolver.QUERY_ARG_SQL_SELECTION,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME + " = ?");
            b.putStringArray(ContentResolver.QUERY_ARG_SQL_SELECTION_ARGS, new String[] { name });
            String id = scan(cr.query(children, PROJ, b, null), name);
            if (id != null) return id;
        } catch (Exception e) { /* provedor sem selecao */ }
        try {
            Bundle b = new Bundle();
            b.putString(DocumentsContract.QUERY_ARG_DISPLAY_NAME, name);
            String id = scan(cr.query(children, PROJ, b, null), name);
            if (id != null) return id;
        } catch (Exception e) { /* provedor sem busca por nome */ }
        try {
            return scan(cr.query(children, PROJ, null, null, null), name);
        } catch (Exception e) {
            return null;
        }
    }

    private String scan(Cursor c, String name) {
        if (c == null) return null;
        String best = null;
        long bestModified = -1;
        try {
            while (c.moveToNext()) {
                if (!name.equals(c.getString(1))) continue;
                if ("vnd.android.document/directory".equals(c.getString(2))) continue;
                long modified = c.isNull(4) ? 0 : c.getLong(4);
                if (best == null || modified >= bestModified) {
                    best = c.getString(0);
                    bestModified = modified;
                }
            }
        } catch (Exception e) { /* listagem parcial: vale o que achou */ }
        finally { c.close(); }
        return best;
    }
}
