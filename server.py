import http.server
import os

os.chdir(os.path.dirname(os.path.abspath(__file__)))


class Handler(http.server.SimpleHTTPRequestHandler):
    # Like GitHub Pages, serve /foo from foo.html when nothing exists at /foo.
    # The self-hosted Firebase auth pages rely on this (/__/auth/handler).
    def translate_path(self, path):
        fs_path = super().translate_path(path)
        if not os.path.exists(fs_path) and os.path.isfile(fs_path + ".html"):
            return fs_path + ".html"
        return fs_path


server = http.server.HTTPServer(("", 8080), Handler)
print(f"Serving movie-ranker at http://localhost:8080")
server.serve_forever()
