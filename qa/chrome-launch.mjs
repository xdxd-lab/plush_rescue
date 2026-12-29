// Both supervisors must follow the latest launch, even between stderr chunks.
// Never pair the new profile with the previous PID or parse an incomplete PID.
export function latestLaunch(stderr){
 const launch=stderr.slice(stderr.lastIndexOf('\nprofile ')+1);
 return {profile:launch.match(/^profile (.+)\n/m)?.[1]??null,
  pid:Number(launch.match(/^chrome pid (\d+)\n/m)?.[1]??0)};
}
