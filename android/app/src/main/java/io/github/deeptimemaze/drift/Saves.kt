package io.github.deeptimemaze.drift

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import org.json.JSONObject
import java.io.OutputStream
import java.util.UUID

// Saves takes and sounds in Downloads/Drift. The page sends each file in pieces.
class Saves(private val ctx: Context) {
    private val open = mutableMapOf<String, Pair<Uri, OutputStream>>()
    private fun ok() = JSONObject().put("ok", true)
    private fun fail() = JSONObject().put("ok", false).put("why", "The file could not be saved. Is the phone full?")

    fun begin(name: String, mime: String): JSONObject {
        val clean = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").take(120).ifBlank { "Drift" }
        val v = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, clean)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Drift")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        return try {
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v) ?: return fail()
            val out = ctx.contentResolver.openOutputStream(uri) ?: run { ctx.contentResolver.delete(uri, null, null); return fail() }
            val id = UUID.randomUUID().toString(); open[id] = uri to out
            ok().put("file", id)
        } catch (e: Exception) { fail() }
    }
    fun part(id: String, data: String): JSONObject {
        val (uri, out) = open[id] ?: return fail()
        return try { out.write(Base64.decode(data, Base64.DEFAULT)); ok() } catch (e: Exception) { drop(id, uri, out); fail() }
    }
    fun end(id: String): JSONObject {
        val (uri, out) = open.remove(id) ?: return fail()
        return try {
            out.close()
            ctx.contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null); ok()
        } catch (e: Exception) { drop(id, uri, out); fail() }
    }
    private fun drop(id: String, uri: Uri, out: OutputStream) {
        open.remove(id); try { out.close() } catch (e: Exception) {}; try { ctx.contentResolver.delete(uri, null, null) } catch (e: Exception) {}
    }
    fun dropAll() { for ((id, f) in open.toMap()) drop(id, f.first, f.second) }
}
