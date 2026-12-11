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
    int moduleIndex = 0;
    foreach (dynamic entry in ((dynamic)package).Files)
    {
        if (entry.IsDeletion()) continue;
        string name = entry.Name.Replace('\\', '/');
        if (args[1] == "list-package")
        {
            Console.WriteLine($"{name}\t{entry.Size()}");
        }
        else if (Path.GetFileName(name).Equals("meta.lsx", StringComparison.OrdinalIgnoreCase))
        {
            var directory = Directory.CreateDirectory(Path.Combine(args[3], (moduleIndex++).ToString()));
            using Stream input = entry.CreateContentReader();
            using var output = File.Create(Path.Combine(directory.FullName, "meta.lsx"));
            input.CopyTo(output);
        }
    }
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine(error.GetBaseException().Message);
    return 1;
}
