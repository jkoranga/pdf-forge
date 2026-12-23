package com.jkoranga.pdfforge;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.util.Locale;

/**
 * Lightweight zero-dependency ContentProvider to share exported PDFs/Office files
 * and host temporary camera capture URIs without requiring AndroidX FileProvider.
 */
public final class ShareProvider extends ContentProvider {
    public static final String AUTHORITY = "com.jkoranga.pdfforge.files";

    public static Uri uriFor(String relativeName) {
        return Uri.parse("content://" + AUTHORITY + "/" + Uri.encode(relativeName));
    }

    private File resolveSafe(Uri uri) throws FileNotFoundException {
        String seg = uri.getLastPathSegment();
        if (seg == null || seg.isEmpty() || seg.contains("..") || seg.contains("/") || seg.contains("\\")) {
            throw new FileNotFoundException("Invalid file name");
        }
        File dir = new File(getContext().getCacheDir(), "shared");
        if (!dir.exists()) dir.mkdirs();
        return new File(dir, seg);
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolveSafe(uri);
        int flags = ParcelFileDescriptor.parseMode(mode == null ? "r" : mode);
        if ((flags & ParcelFileDescriptor.MODE_WRITE_ONLY) != 0 || (flags & ParcelFileDescriptor.MODE_READ_WRITE) != 0) {
            flags |= ParcelFileDescriptor.MODE_CREATE;
        }
        return ParcelFileDescriptor.open(file, flags);
    }

    @Override public String getType(Uri uri) {
        String name = uri.getLastPathSegment();
        if (name == null || !name.contains(".")) return "application/octet-stream";
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if ("pdf".equals(ext)) return "application/pdf";
        if ("docx".equals(ext)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if ("pptx".equals(ext)) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if ("xlsx".equals(ext)) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        return mime != null ? mime : "application/octet-stream";
    }

    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        try {
            File file = resolveSafe(uri);
            String[] cols = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor cursor = new MatrixCursor(cols, 1);
            Object[] row = new Object[cols.length];
            for (int i = 0; i < cols.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = file.getName();
                else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = file.length();
            }
            cursor.addRow(row);
            return cursor;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
