#!/usr/bin/env python3
"""
Code Interpreter untuk Data Analyst Agent
Menjalankan kode Python pada dataframe dari file CSV/Excel
"""

import sys
import io
import os
import json
import base64
import re
from contextlib import nullcontext
import pandas as pd
import matplotlib
matplotlib.use('Agg')  # Non-interactive backend
import matplotlib.pyplot as plt
import seaborn as sns
from matplotlib import font_manager
from matplotlib.collections import LineCollection, QuadMesh
from matplotlib.colors import to_rgb
from matplotlib.legend import Legend
from matplotlib.text import Text

# Gaya grafik mengikuti UI web (font dan warna yang sama)
LIGHT = '#F4F1EA'
for font in ('MonaSans-Medium.ttf', 'MonaSans-Bold.ttf'):
    font_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fonts', font)
    if os.path.exists(font_path):  # tanpa font ini grafik memakai DejaVu Sans
        font_manager.fontManager.addfont(font_path)
plt.rcParams.update({
    'font.family': ['Mona Sans', 'DejaVu Sans'], 'font.weight': 'medium', 'font.size': 13,
    # Latar transparan, karena grafik tampil langsung di halaman gelap
    'figure.facecolor': 'none', 'axes.facecolor': 'none', 'savefig.facecolor': 'none', 'savefig.transparent': True,
    'text.color': LIGHT, 'axes.labelcolor': '#A09DA8', 'xtick.color': '#CFCCD6', 'ytick.color': '#A09DA8',
    'axes.titlesize': 16, 'axes.titleweight': 'bold', 'axes.titlelocation': 'left', 'axes.titlepad': 18,
    'axes.edgecolor': '#4A4754', 'axes.spines.top': False, 'axes.spines.right': False, 'axes.spines.left': False,
    'axes.grid': True, 'axes.grid.axis': 'y', 'axes.axisbelow': True, 'grid.color': '#2B2932',
    'legend.frameon': False, 'patch.edgecolor': 'none',
    'xtick.major.size': 0, 'ytick.major.size': 0, 'xtick.major.pad': 9,
    'axes.prop_cycle': matplotlib.cycler(color=['#D28E05', '#338CED', '#EB6263', '#9887EF', '#00A888', '#E76624', '#D973B5', '#7FA82B', '#2FA9C4', '#B5533C']),
})
# Tema dari kode AI dibuat untuk latar terang, jadi teksnya tidak terbaca di halaman gelap
sns.set_theme = sns.set = sns.set_style = sns.set_context = plt.style.use = lambda *args, **kwargs: None
plt.style.context = lambda *args, **kwargs: nullcontext()


def fit_to_page(fig):
    """Terangkan teks dan garis gelap di atas latar, dan miringkan label sumbu X yang bertabrakan"""
    fig.canvas.draw()
    is_dark = lambda color: max(to_rgb(color)) < 0.35

    def on_fill(text):
        box = text.get_window_extent()
        center = ((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)
        return text.get_bbox_patch() is not None or any(
            any(patch.get_fill() and patch.contains_point(center) for patch in ax.patches)
            or ((ax.images or any(isinstance(c, QuadMesh) for c in ax.collections)) and ax.bbox.contains(*center))
            for ax in fig.axes
        )

    for text in fig.findobj(Text):
        if text.get_text() and is_dark(text.get_color()) and not on_fill(text):
            text.set_color(LIGHT)
    # Garis data dan legendanya saja. Garis bantu memang gelap.
    legends = fig.findobj(Legend)
    for line in [line for group in (*fig.axes, *legends) for line in group.get_lines()]:
        if is_dark(line.get_color()):
            line.set_color(LIGHT)
    for lines in fig.findobj(LineCollection):  # misalnya error bar
        colors = lines.get_color()
        if len(colors) and all(is_dark(color) for color in colors):
            lines.set_color(LIGHT)

    for ax in fig.axes:
        labels = [label for label in ax.get_xticklabels() if label.get_text() and label.get_visible()]
        boxes = [label.get_window_extent() for label in labels]
        if any(a.x1 > b.x0 for a, b in zip(boxes, boxes[1:])) and not any(label.get_rotation() for label in labels):
            plt.setp(labels, rotation=35, ha='right', rotation_mode='anchor')


def usage_and_exit():
    sys.stderr.write("Usage: python code_interpreter.py <file_path> <code_to_run>\n")
    sys.stderr.write("Example: python code_interpreter.py data.csv \"print(df['Harga'].mean())\"\n")
    sys.exit(1)


def load_data(file_path: str) -> pd.DataFrame:
    """Load CSV atau Excel file ke pandas DataFrame"""
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"File tidak ditemukan: {file_path}")
    
    ext = os.path.splitext(file_path)[1].lower()
    
    try:
        if ext == ".csv":
            df = pd.read_csv(file_path)
        elif ext in [".xlsx", ".xls"]:
            df = pd.read_excel(file_path)
        else:
            raise ValueError(f"Format file tidak didukung: {ext}. Gunakan .csv, .xlsx, atau .xls")
        
        # Bersihkan NaN
        df = df.fillna("")
        return df
    except Exception as e:
        raise RuntimeError(f"Gagal membaca file: {e}")


def sanitize_code(code: str) -> str:
    """
    Sanitasi kode sederhana untuk keamanan dasar
    Cegah penggunaan fungsi berbahaya dan auto-fix common issues
    """
    # Auto-fix: Replace plt.show() dengan show_chart() (case-insensitive)
    # Handle berbagai variasi: plt.show(), plt.show( ), plt.show(block=True), dll
    # Pattern untuk match plt.show() dengan berbagai variasi
    # Match: plt.show() atau plt.show(...) dengan parameter apapun
    plt_show_pattern = re.compile(r'plt\.show\s*\([^)]*\)', re.IGNORECASE)
    code = plt_show_pattern.sub('show_chart()', code)
    
    # Daftar keywords berbahaya yang tidak boleh ada
    # Note: matplotlib dan seaborn sudah diimport, jadi tidak perlu block
    # plt.show() sudah di-handle dengan auto-replace di atas, jadi tidak perlu di-forbidden
    dangerous_keywords = [
        "import os",
        "import sys",
        "import subprocess",
        "__import__",
        "eval(",
        "exec(",  # Nested exec
        "compile(",
        "open(",  # File operations
        "file(",
        "input(",
        "raw_input(",
    ]
    
    code_lower = code.lower()
    for keyword in dangerous_keywords:
        if keyword in code_lower:
            raise ValueError(
                f"Kode tidak diizinkan: mengandung '{keyword}'. "
                f"Hanya operasi pandas dan matematika yang diperbolehkan."
            )
    
    return code


def run_code(df: pd.DataFrame, code: str) -> str:
    """
    Jalankan kode Python dengan dataframe yang tersedia
    Tangkap output dari print statements dan chart data
    """
    # Siapkan environment untuk exec
    # Berikan akses ke pandas dan numpy (common libraries untuk analisis)
    import numpy as np
    
    # Helper function untuk menampilkan chart
    def show_chart():
        """
        Simpan plot saat ini ke buffer memory, encode ke Base64,
        dan print dengan format khusus untuk parsing Go.
        Setelah mencetak, tutup figure agar tidak terjadi duplikasi.
        """
        # Cek apakah ada figure aktif
        if len(plt.get_fignums()) == 0:
            # Tidak ada figure, tidak perlu melakukan apa-apa
            return
        
        fit_to_page(plt.gcf())
        
        # Simpan plot ke buffer memory
        buffer = io.BytesIO()
        plt.savefig(buffer, format='png', dpi=200, bbox_inches='tight')
        buffer.seek(0)
        
        # Encode ke Base64 string
        chart_base64 = base64.b64encode(buffer.read()).decode('utf-8')
        
        # Print dengan format khusus untuk parsing Go
        print(f"[CHART_DATA:{chart_base64}]")
        
        # Tutup semua figure setelah mencetak agar tidak terjadi duplikasi
        # Ini penting untuk auto-flush: jika AI sudah panggil show_chart(), 
        # figure sudah ditutup, jadi auto-flush tidak akan duplikat
        plt.close('all')
        buffer.close()
    
    # Prepare restricted builtins
    safe_builtins = {
        "abs": abs, "all": all, "any": any, "ascii": ascii, "bin": bin, "bool": bool,
        "bytearray": bytearray, "bytes": bytes, "callable": callable, "chr": chr,
        "complex": complex, "dict": dict, "divmod": divmod, "enumerate": enumerate,
        "filter": filter, "float": float, "format": format, "frozenset": frozenset,
        "getattr": getattr, "hasattr": hasattr, "hash": hash, "hex": hex, "id": id,
        "int": int, "isinstance": isinstance, "issubclass": issubclass, "iter": iter,
        "len": len, "list": list, "map": map, "max": max, "min": min, "next": next,
        "object": object, "oct": oct, "ord": ord, "pow": pow, "print": print,
        "range": range, "repr": repr, "reversed": reversed, "round": round,
        "set": set, "slice": slice, "sorted": sorted, "str": str, "sum": sum,
        "tuple": tuple, "type": type, "zip": zip,
    }

    exec_globals = {
        "df": df,
        "pd": pd,
        "np": np,
        "plt": plt,
        "sns": sns,
        "show_chart": show_chart,
        "__builtins__": safe_builtins,
    }
    
    # Capture stdout
    old_stdout = sys.stdout
    sys.stdout = captured_output = io.StringIO()
    
    try:
        # Jalankan kode
        exec(code, exec_globals)
        
        # AUTO-FLUSH: Cek apakah ada figure matplotlib yang aktif setelah exec selesai
        # Ini memastikan grafik tetap terkirim meskipun AI lupa memanggil show_chart()
        active_figures = plt.get_fignums()
        if len(active_figures) > 0:
            # Ada figure aktif yang belum di-display
            # Panggil show_chart() secara otomatis
            sys.stderr.write(f"[CodeInterpreter] Auto-flush: Found {len(active_figures)} active figure(s), automatically calling show_chart()\n")
            show_chart()
            # Note: show_chart() sudah menutup figure, jadi tidak perlu close lagi
        
        # Ambil output
        output = captured_output.getvalue()
        return output.strip()
    
    finally:
        # Restore stdout
        sys.stdout = old_stdout
        # Cleanup: close any remaining figures (safety net, biasanya sudah ditutup oleh show_chart)
        plt.close('all')


def main():
    if len(sys.argv) < 3:
        usage_and_exit()
    
    file_path = sys.argv[1]
    code_to_run = sys.argv[2]
    
    try:
        # Load data
        sys.stderr.write(f"[CodeInterpreter] Loading file: {file_path}\n")
        df = load_data(file_path)
        sys.stderr.write(f"[CodeInterpreter] Data loaded: {df.shape[0]} rows, {df.shape[1]} columns\n")
        sys.stderr.write(f"[CodeInterpreter] Columns: {', '.join(df.columns.tolist())}\n")
        
        # Sanitasi kode
        sys.stderr.write(f"[CodeInterpreter] Sanitizing code...\n")
        original_code = code_to_run
        sanitized_code = sanitize_code(code_to_run)
        
        # Log jika ada perubahan (auto-fix)
        if original_code != sanitized_code:
            sys.stderr.write(f"[CodeInterpreter] Auto-fixed code (replaced plt.show() with show_chart())\n")
        
        # Jalankan kode
        sys.stderr.write(f"[CodeInterpreter] Executing code:\n{sanitized_code}\n")
        result = run_code(df, sanitized_code)
        
        sys.stderr.write(f"[CodeInterpreter] Execution successful\n")
        
        # Output hasil ke stdout (UTF-8)
        if result:
            sys.stdout.buffer.write(result.encode("utf-8", errors="ignore"))
        else:
            # Jika tidak ada output, kirim pesan kosong
            sys.stdout.buffer.write(b"")
    
    except SyntaxError as e:
        error_msg = f"SyntaxError: {e}\nKode Python tidak valid."
        sys.stderr.write(json.dumps({"error": error_msg}) + "\n")
        sys.exit(1)
    
    except (KeyError, ValueError, TypeError, AttributeError) as e:
        # Error umum saat analisis data
        error_msg = f"{type(e).__name__}: {e}"
        sys.stderr.write(json.dumps({"error": error_msg}) + "\n")
        sys.exit(1)
    
    except Exception as e:
        error_msg = f"Error: {e}"
        sys.stderr.write(json.dumps({"error": error_msg}) + "\n")
        sys.exit(1)


if __name__ == "__main__":
    main()

