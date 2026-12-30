"""Adapt the pinned upstream experimental multimodal CLI for raw benchmark output."""
import pathlib
import sys

path = pathlib.Path(sys.argv[1])
source = path.read_text()
needle = 'LOG("%s", common_token_to_piece(ctx.lctx, token_id).c_str());'
start = source.index("static int generate_response(")
end = source.index("// feed an audio file", start)
section = source[start:end]
section = section.replace("    llama_tokens generated_tokens;", '    ocr_mark("generate", 0);\n    int ocr_emitted = 0;\n    llama_tokens generated_tokens;', 1)
assert section.count(needle) == 1, "Upstream generator changed"
section = section.replace(needle, """const auto piece = common_token_to_piece(ctx.lctx, token_id);
        if (fwrite(piece.data(), 1, piece.size(), stdout) != piece.size()) {
            return 1;
        }
        ++ocr_emitted;
        if (ocr_emitted == 1) ocr_mark("first_token", ocr_emitted);
        if (ocr_emitted % 16 == 0) ocr_mark("tokens", ocr_emitted);""")
needle = "    std::string generated_text = common_detokenize(ctx.lctx, generated_tokens);"
assert section.count(needle) == 1
section = section.replace(needle, """    ocr_mark("tokens", ocr_emitted);
    // A truncated reading must not be reported as a successful benchmark.
    if (g_is_interrupted || generated_tokens.size() >= (size_t)n_predict) {
        ocr_mark(g_is_interrupted ? "interrupted" : "truncated", ocr_emitted);
        return 1;
    }
    ocr_mark("done", ocr_emitted);
""" + needle)
source = source[:start] + section + source[end:]
# Mark only fixed stage names and monotonic timings; never write prompt/image contents.
for anchor, mark in [
    ("    mtmd_cli_context ctx(params);", "load"),
    ("        for (const auto & image : params.image) {", "media"),
    ("        if (eval_message(ctx, msg)) {", "prefill"),
    ("                res = mtmd_batch_encode(mbatch.get());", "vision"),
    ("            res = mtmd_helper_decode_batch_chunk(ctx.ctx_vision.get(),", "decode"),
]:
    assert source.count(anchor) == 1, f"Upstream stage anchor changed: {mark}"
    indent = anchor[:len(anchor) - len(anchor.lstrip())]
    source = source.replace(anchor, indent + f'ocr_mark("{mark}", 0);\n' + anchor)
# The private worker receives only one bounded integer via its environment.
needle = "        mparams.n_threads        = params.cpuparams.n_threads;"
assert source.count(needle) == 1, "Upstream vision thread configuration changed"
source = source.replace(needle, """        const int vision_threads = ocr_vision_threads();
        mparams.n_threads        = vision_threads > 0 ? vision_threads : params.cpuparams.n_threads;
        ocr_mark("vision_threads", mparams.n_threads);""")
needle = "    ggml_backend_load_all();"
assert source.count(needle) == 1, "Upstream backend initialization changed"
source = source.replace(needle, needle + """
    if (ocr_vulkan_vision()) {
        auto reg = ggml_backend_reg_by_name("Vulkan");
        if (!reg || ggml_backend_reg_dev_count(reg) != 1) {
            ocr_mark("vulkan_unavailable", 0);
            return 3;
        }
        auto device = ggml_backend_reg_dev_get(reg, 0);
        if (!device || (ggml_backend_dev_type(device) != GGML_BACKEND_DEVICE_TYPE_GPU &&
                        ggml_backend_dev_type(device) != GGML_BACKEND_DEVICE_TYPE_IGPU)) {
            ocr_mark("vulkan_unavailable", 0);
            return 3;
        }
        params.devices = {nullptr};
        params.n_gpu_layers = 0;
        params.no_kv_offload = true;
        params.no_op_offload = true;
        params.mmproj_use_gpu = true;
        params.mmproj_device = device;
    }
""")
needle = "        video_ffmpeg_bin_dir = params.video_ffmpeg_bin_dir;"
assert source.count(needle) == 1, "Upstream vision initialization changed"
source = source.replace(needle, '        if (ocr_vulkan_vision()) ocr_mark("vision_vulkan", 0);\n' + needle)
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
    if (ocr_vision_threads() < 0) return 2;
    const char * gpu = std::getenv("OCR_LAB_VULKAN_VISION");
    if (gpu && std::strcmp(gpu, "0") != 0 && std::strcmp(gpu, "1") != 0) return 2;
    if (argc == 2 && std::strcmp(argv[1], "--ocr-lab-probe") == 0) return 0;
#endif
""")
path.write_text("""#include <chrono>
#include <cstdio>
static const auto ocr_started = std::chrono::steady_clock::now();
static void ocr_mark(const char * stage, int tokens) {
    const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(
        std::chrono::steady_clock::now() - ocr_started).count();
    std::fprintf(stderr, "OCR_LAB %s %lld %d\\n", stage, static_cast<long long>(ms), tokens);
    std::fflush(stderr);
}

#include <cstdlib>
#include <cstring>
#include <initializer_list>
#include "ggml-backend.h"
static bool ocr_vulkan_vision() {
    const char * value = std::getenv("OCR_LAB_VULKAN_VISION");
    return value && std::strcmp(value, "1") == 0;
}
static int ocr_vision_threads() {
    const char * value = std::getenv("OCR_LAB_VISION_THREADS");
    if (!value) return 0; // Preserve upstream default for non-app CLI usage.
    for (const int count : {2, 4, 6, 8}) {
        if (value[0] == '0' + count && value[1] == '\\0') return count;
    }
    return -1;
}
#ifdef __ANDROID__
#include <signal.h>
#include <unistd.h>
#include <sys/prctl.h>
#endif
""" + source)
