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

    # Like GitHub Pages, answer unknown paths with 404.html. It forwards title
    # URLs such as /movie/123 into the app.
    def send_error(self, code, message=None, explain=None):
        if code != 404 or not os.path.isfile("404.html"):
            return super().send_error(code, message, explain)
        with open("404.html", "rb") as f:
            body = f.read()
        self.send_response(404)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)


server = http.server.HTTPServer(("", 8080), Handler)
print(f"Serving movie-ranker at http://localhost:8080")
server.serve_forever()
