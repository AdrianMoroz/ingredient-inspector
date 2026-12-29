package lt.adrianmoroz.vulkanprobe;
public final class ProbeResultTest {
    private static void check(boolean expected, int exit, String output, boolean truncated, String stop) {
        if (ProbeResult.passed(exit, output, truncated, stop) != expected)
            throw new AssertionError("incorrect result policy");
    }
    public static void main(String[] args) {
        check(true,0,"Selected GPU\nPROBE_PASS_128\n",false,null);
        check(false,1,"PROBE_PASS_128\n",false,null);
        check(false,0,"PROBE_PASS_128\n",false,"Cancelled");
        check(false,0,"PROBE_PASS_128\n",true,null);
        check(false,0,"PROBE_PASS_128\nError",false,null);
        check(false,0,"not PROBE_PASS_128",false,null);
        check(false,0,"",false,null);
        check(false,0,null,false,null);
        System.out.println("Probe result policy passed");
    }
}
