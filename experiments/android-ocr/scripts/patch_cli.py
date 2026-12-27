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
path.write_text("#include <cstdio>\n" + source)
