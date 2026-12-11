using System.Reflection;
using System.Runtime.Loader;

// LSLib and its dependencies arrive together in the user's ExportTool installation.
var library = Path.GetFullPath(args[0]);
AssemblyLoadContext.Default.Resolving += (context, name) =>
{
    var dependency = Path.Combine(Path.GetDirectoryName(library)!, name.Name + ".dll");
    return File.Exists(dependency) ? context.LoadFromAssemblyPath(dependency) : null;
};

try
{
    var assembly = AssemblyLoadContext.Default.LoadFromAssemblyPath(library);
    var type = assembly.GetType("LSLib.LS.PackageReader", throwOnError: true)!;
    if (args[1] == "probe") return 0;
    dynamic reader = Activator.CreateInstance(type)!;
    using IDisposable package = reader.Read(args[2], false);
    foreach (dynamic entry in ((dynamic)package).Files)
    {
        if (entry.IsDeletion()) continue;
        string name = entry.Name.Replace('\\', '/');
        if (args[1] == "list-package")
        {
            Console.WriteLine(name);
        }
        else if (Path.GetFileName(name).Equals("meta.lsx", StringComparison.OrdinalIgnoreCase))
        {
            // Vortex only consumes the first module metadata file. Keep its output path local.
            using Stream input = entry.CreateContentReader();
            using var output = File.Create(Path.Combine(args[3], "meta.lsx"));
            input.CopyTo(output);
            break;
        }
    }
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine(error.GetBaseException().Message);
    return 1;
}
