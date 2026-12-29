// Standalone, bounded Vulkan compute test. No input, model, JNI or network.
#include <vulkan/vulkan.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <signal.h>
#include <sys/prctl.h>
#include <unistd.h>
#include "probe_shader.h"

#define COUNT 128u
#define SIZE (COUNT * sizeof(uint32_t))
#define TRY(call) do { VkResult r = (call); if (r != VK_SUCCESS) { \
    printf("Error: %s (%d)\n", #call, (int)r); goto done; } } while (0)
#define VERSION(v) VK_VERSION_MAJOR(v), VK_VERSION_MINOR(v), VK_VERSION_PATCH(v)

int main(int argc, char **argv) {
    setvbuf(stdout, NULL, _IOLBF, 0);
    char *end = NULL;
    long parent = argc == 2 ? strtol(argv[1], &end, 10) : -1;
    if (parent <= 1 || !end || *end || getppid() != parent ||
        prctl(PR_SET_PDEATHSIG, (unsigned long)SIGKILL, 0UL, 0UL, 0UL) != 0 || getppid() != parent) {
        puts("Parent process guard failed");
        return 1;
    }
    VkInstance instance = VK_NULL_HANDLE;
    VkDevice device = VK_NULL_HANDLE;
    VkBuffer buffer = VK_NULL_HANDLE;
    VkDeviceMemory memory = VK_NULL_HANDLE;
    VkDescriptorSetLayout layout = VK_NULL_HANDLE;
    VkPipelineLayout pipeline_layout = VK_NULL_HANDLE;
    VkShaderModule shader = VK_NULL_HANDLE;
    VkPipeline pipeline = VK_NULL_HANDLE;
    VkDescriptorPool pool = VK_NULL_HANDLE;
    VkCommandPool commands = VK_NULL_HANDLE;
    VkFence fence = VK_NULL_HANDLE;
    VkPhysicalDevice *physical = NULL;
    VkQueueFamilyProperties *families = NULL;
    void *mapped = NULL;
    int submitted = 0, status = 1;
    uint32_t version = VK_API_VERSION_1_0;
    PFN_vkEnumerateInstanceVersion enumerate_version =
        (PFN_vkEnumerateInstanceVersion)vkGetInstanceProcAddr(NULL, "vkEnumerateInstanceVersion");
    if (enumerate_version) TRY(enumerate_version(&version));
    printf("Loader API: %u.%u.%u\n", VERSION(version));
    VkApplicationInfo app = { .sType = VK_STRUCTURE_TYPE_APPLICATION_INFO,
        .pApplicationName = "Ingredient Vulkan Probe",
        .apiVersion = version >= VK_API_VERSION_1_1 ? VK_API_VERSION_1_1 : VK_API_VERSION_1_0 };
    VkInstanceCreateInfo ci = { .sType = VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, .pApplicationInfo = &app };
    TRY(vkCreateInstance(&ci, NULL, &instance));
    uint32_t n = 0;
    TRY(vkEnumeratePhysicalDevices(instance, &n, NULL));
    if (!n || n > 16) { puts("Unsupported physical device count"); goto done; }
    physical = calloc(n, sizeof(*physical));
    if (!physical) goto done;
    TRY(vkEnumeratePhysicalDevices(instance, &n, physical));
    VkPhysicalDevice selected = VK_NULL_HANDLE;
    uint32_t family = 0;
    VkPhysicalDeviceMemoryProperties mem = {0};
    for (uint32_t i = 0; i < n; ++i) {
        VkPhysicalDeviceProperties p;
        vkGetPhysicalDeviceProperties(physical[i], &p);
        printf("Device %u: %.255s (vendor=0x%x, device=0x%x, type=%u)\n",
            i, p.deviceName, p.vendorID, p.deviceID, p.deviceType);
        printf("Device API: %u.%u.%u; driver version (raw): 0x%x\n", VERSION(p.apiVersion), p.driverVersion);
        VkPhysicalDeviceMemoryProperties props;
        vkGetPhysicalDeviceMemoryProperties(physical[i], &props);
        for (uint32_t h = 0; h < props.memoryHeapCount; ++h)
            printf("Heap %u: %llu MiB; device-local=%s\n", h,
                (unsigned long long)(props.memoryHeaps[h].size / (1024u * 1024u)),
                (props.memoryHeaps[h].flags & VK_MEMORY_HEAP_DEVICE_LOCAL_BIT) ? "yes" : "no");
        if (app.apiVersion >= VK_API_VERSION_1_1 && p.apiVersion >= VK_API_VERSION_1_2) {
            VkPhysicalDeviceShaderFloat16Int8Features fp = {
                .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SHADER_FLOAT16_INT8_FEATURES };
            VkPhysicalDeviceFeatures2 features = { .sType = VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2, .pNext = &fp };
            vkGetPhysicalDeviceFeatures2(physical[i], &features);
            printf("shaderFloat16=%u; shaderInt8=%u\n", fp.shaderFloat16, fp.shaderInt8);
        }
        // Never mistake a software/CPU Vulkan implementation for actual GPU compute.
        if (selected || (p.deviceType != VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU &&
                         p.deviceType != VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU)) continue;
        uint32_t count = 0;
        vkGetPhysicalDeviceQueueFamilyProperties(physical[i], &count, NULL);
        if (!count || count > 128) continue;
        families = calloc(count, sizeof(*families));
        if (!families) goto done;
        vkGetPhysicalDeviceQueueFamilyProperties(physical[i], &count, families);
        for (uint32_t q = 0; q < count; ++q) {
            if (families[q].queueCount && (families[q].queueFlags & VK_QUEUE_COMPUTE_BIT)) {
                selected = physical[i]; family = q; mem = props;
                printf("Selected GPU: %.255s; compute queue family=%u\n", p.deviceName, q);
                break;
            }
        }
        free(families); families = NULL;
    }
    if (!selected) { puts("No physical GPU with a compute queue"); goto done; }
    float priority = 1;
    VkDeviceQueueCreateInfo qi = { .sType = VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
        .queueFamilyIndex = family, .queueCount = 1, .pQueuePriorities = &priority };
    VkDeviceCreateInfo di = { .sType = VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO,
        .queueCreateInfoCount = 1, .pQueueCreateInfos = &qi };
    TRY(vkCreateDevice(selected, &di, NULL, &device));
    VkQueue queue;
    vkGetDeviceQueue(device, family, 0, &queue);
    VkBufferCreateInfo bi = { .sType = VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO, .size = SIZE,
        .usage = VK_BUFFER_USAGE_STORAGE_BUFFER_BIT, .sharingMode = VK_SHARING_MODE_EXCLUSIVE };
    TRY(vkCreateBuffer(device, &bi, NULL, &buffer));
    VkMemoryRequirements req;
    vkGetBufferMemoryRequirements(device, buffer, &req);
    if (req.size < SIZE || req.size > 1024u * 1024u) { puts("Unexpected buffer allocation size"); goto done; }
    uint32_t type = UINT32_MAX;
    for (uint32_t i = 0; i < mem.memoryTypeCount; ++i) {
        if ((req.memoryTypeBits & (1u << i)) &&
            (mem.memoryTypes[i].propertyFlags & VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT)) {
            type = i;
            if (mem.memoryTypes[i].propertyFlags & VK_MEMORY_PROPERTY_HOST_COHERENT_BIT) break;
        }
    }
    if (type == UINT32_MAX) { puts("No host-visible storage memory"); goto done; }
    VkMemoryAllocateInfo ai = { .sType = VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
        .allocationSize = req.size, .memoryTypeIndex = type };
    TRY(vkAllocateMemory(device, &ai, NULL, &memory));
    TRY(vkBindBufferMemory(device, buffer, memory, 0));
    TRY(vkMapMemory(device, memory, 0, VK_WHOLE_SIZE, 0, &mapped));
    memset(mapped, 0, SIZE);
    VkMappedMemoryRange range = { .sType = VK_STRUCTURE_TYPE_MAPPED_MEMORY_RANGE,
        .memory = memory, .offset = 0, .size = VK_WHOLE_SIZE };
    TRY(vkFlushMappedMemoryRanges(device, 1, &range));
    VkDescriptorSetLayoutBinding binding = { .binding = 0, .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
        .descriptorCount = 1, .stageFlags = VK_SHADER_STAGE_COMPUTE_BIT };
    VkDescriptorSetLayoutCreateInfo li = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_LAYOUT_CREATE_INFO,
        .bindingCount = 1, .pBindings = &binding };
    TRY(vkCreateDescriptorSetLayout(device, &li, NULL, &layout));
    VkPipelineLayoutCreateInfo pli = { .sType = VK_STRUCTURE_TYPE_PIPELINE_LAYOUT_CREATE_INFO,
        .setLayoutCount = 1, .pSetLayouts = &layout };
    TRY(vkCreatePipelineLayout(device, &pli, NULL, &pipeline_layout));
    VkShaderModuleCreateInfo si = { .sType = VK_STRUCTURE_TYPE_SHADER_MODULE_CREATE_INFO,
        .codeSize = sizeof(probe_shader), .pCode = probe_shader };
    TRY(vkCreateShaderModule(device, &si, NULL, &shader));
    VkComputePipelineCreateInfo pi = { .sType = VK_STRUCTURE_TYPE_COMPUTE_PIPELINE_CREATE_INFO,
        .stage = { .sType = VK_STRUCTURE_TYPE_PIPELINE_SHADER_STAGE_CREATE_INFO,
            .stage = VK_SHADER_STAGE_COMPUTE_BIT, .module = shader, .pName = "main" },
        .layout = pipeline_layout };
    TRY(vkCreateComputePipelines(device, VK_NULL_HANDLE, 1, &pi, NULL, &pipeline));
    VkDescriptorPoolSize ps = { .type = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .descriptorCount = 1 };
    VkDescriptorPoolCreateInfo dpi = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_POOL_CREATE_INFO,
        .maxSets = 1, .poolSizeCount = 1, .pPoolSizes = &ps };
    TRY(vkCreateDescriptorPool(device, &dpi, NULL, &pool));
    VkDescriptorSet set;
    VkDescriptorSetAllocateInfo dsi = { .sType = VK_STRUCTURE_TYPE_DESCRIPTOR_SET_ALLOCATE_INFO,
        .descriptorPool = pool, .descriptorSetCount = 1, .pSetLayouts = &layout };
    TRY(vkAllocateDescriptorSets(device, &dsi, &set));
    VkDescriptorBufferInfo db = { .buffer = buffer, .offset = 0, .range = SIZE };
    VkWriteDescriptorSet write = { .sType = VK_STRUCTURE_TYPE_WRITE_DESCRIPTOR_SET,
        .dstSet = set, .dstBinding = 0, .descriptorCount = 1,
        .descriptorType = VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, .pBufferInfo = &db };
    vkUpdateDescriptorSets(device, 1, &write, 0, NULL);
    VkCommandPoolCreateInfo cpi = { .sType = VK_STRUCTURE_TYPE_COMMAND_POOL_CREATE_INFO, .queueFamilyIndex = family };
    TRY(vkCreateCommandPool(device, &cpi, NULL, &commands));
    VkCommandBuffer cmd;
    VkCommandBufferAllocateInfo cai = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_ALLOCATE_INFO,
        .commandPool = commands, .level = VK_COMMAND_BUFFER_LEVEL_PRIMARY, .commandBufferCount = 1 };
    TRY(vkAllocateCommandBuffers(device, &cai, &cmd));
    VkCommandBufferBeginInfo begin = { .sType = VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
        .flags = VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT };
    TRY(vkBeginCommandBuffer(cmd, &begin));
    vkCmdBindPipeline(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, pipeline);
    vkCmdBindDescriptorSets(cmd, VK_PIPELINE_BIND_POINT_COMPUTE, pipeline_layout, 0, 1, &set, 0, NULL);
    vkCmdDispatch(cmd, COUNT / 32u, 1, 1);
    VkMemoryBarrier barrier = { .sType = VK_STRUCTURE_TYPE_MEMORY_BARRIER,
        .srcAccessMask = VK_ACCESS_SHADER_WRITE_BIT, .dstAccessMask = VK_ACCESS_HOST_READ_BIT };
    vkCmdPipelineBarrier(cmd, VK_PIPELINE_STAGE_COMPUTE_SHADER_BIT, VK_PIPELINE_STAGE_HOST_BIT,
        0, 1, &barrier, 0, NULL, 0, NULL);
    TRY(vkEndCommandBuffer(cmd));
    VkFenceCreateInfo fi = { .sType = VK_STRUCTURE_TYPE_FENCE_CREATE_INFO };
    TRY(vkCreateFence(device, &fi, NULL, &fence));
    VkSubmitInfo submit = { .sType = VK_STRUCTURE_TYPE_SUBMIT_INFO, .commandBufferCount = 1, .pCommandBuffers = &cmd };
    puts("Submitting 128 integer operations");
    TRY(vkQueueSubmit(queue, 1, &submit, fence));
    submitted = 1;
    TRY(vkWaitForFences(device, 1, &fence, VK_TRUE, 2000000000ULL));
    submitted = 0;
    TRY(vkInvalidateMappedMemoryRanges(device, 1, &range));
    for (uint32_t i = 0; i < COUNT; ++i) {
        if (((uint32_t *)mapped)[i] != i * 3u + 7u) {
            printf("Incorrect compute output at index %u\n", i); goto done;
        }
    }
    status = 0;
done:
    // An in-flight job must not have its resources destroyed. Exit isolated child;
    // parent watchdog also handles a driver call that never returns.
    if (submitted) { puts("GPU job did not finish normally"); _Exit(1); }
    if (device) {
        if (mapped) vkUnmapMemory(device, memory);
        if (fence) vkDestroyFence(device, fence, NULL);
        if (commands) vkDestroyCommandPool(device, commands, NULL);
        if (pool) vkDestroyDescriptorPool(device, pool, NULL);
        if (pipeline) vkDestroyPipeline(device, pipeline, NULL);
        if (shader) vkDestroyShaderModule(device, shader, NULL);
        if (pipeline_layout) vkDestroyPipelineLayout(device, pipeline_layout, NULL);
        if (layout) vkDestroyDescriptorSetLayout(device, layout, NULL);
        if (buffer) vkDestroyBuffer(device, buffer, NULL);
        if (memory) vkFreeMemory(device, memory, NULL);
        vkDestroyDevice(device, NULL);
    }
    free(families); free(physical);
    if (instance) vkDestroyInstance(instance, NULL);
    if (!status) puts("PROBE_PASS_128");
    return status;
}
