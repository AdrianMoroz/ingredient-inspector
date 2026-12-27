"""Adapt the pinned upstream experimental multimodal CLI for raw benchmark output."""
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
source = path.read_text()
needle = 'LOG("%s", common_token_to_piece(ctx.lctx, token_id).c_str());'
start = source.index("static int generate_response(")
end = source.index("// feed an audio file", start)
section = source[start:end]
assert section.count(needle) == 1, "Upstream generator changed"
section = section.replace(needle, """const auto piece = common_token_to_piece(ctx.lctx, token_id);
        if (fwrite(piece.data(), 1, piece.size(), stdout) != piece.size()) {
            return 1;
        }""")
needle = "    std::string generated_text = common_detokenize(ctx.lctx, generated_tokens);"
assert section.count(needle) == 1
section = section.replace(needle, """    // A truncated reading must not be reported as a successful benchmark.
    if (g_is_interrupted || generated_tokens.size() >= (size_t)n_predict) {
        return 1;
    }
""" + needle)
source = source[:start] + section + source[end:]
main = "int main(int argc, char ** argv) {"
assert source.count(main) == 1, "Upstream main changed"
source = source.replace(main, main + """
#ifdef __ANDROID__
    // Keep an orphaned native worker from continuing if Android kills its parent.
    const char * expected_parent = std::getenv("OCR_LAB_PARENT_PID");
    if (!expected_parent || prctl(PR_SET_PDEATHSIG, SIGKILL) != 0 ||
            std::strtol(expected_parent, nullptr, 10) != getppid()) {
        return 2;
    }
    if (argc == 2 && std::strcmp(argv[1], "--ocr-lab-probe") == 0) return 0;
#endif
""")
path.write_text("""#include <cstdio>
#include <cstdlib>
#include <cstring>
#ifdef __ANDROID__
#include <signal.h>
#include <unistd.h>
#include <sys/prctl.h>
#endif
""" + source)
